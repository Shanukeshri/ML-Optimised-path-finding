from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import torch
import random
import os
import time
import math
import hashlib
import json
import heapq
from typing import Optional
from collections import defaultdict

import torch
import torch.nn as nn
import torch.nn.functional as F

import osmnx as ox
import networkx as nx

# ─── 1. GLOBAL CONFIGURATION ───
# Configure osmnx: cache downloads, suppress console logging, increase limits
ox.settings.use_cache = True
ox.settings.log_console = False
ox.settings.max_query_area_size = 10000000000  # 10 billion sq m (approx 100km x 100km)

app = FastAPI(title="AI Algo Visualizer ML API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory osmnx graph cache keyed by bbox
GRAPH_CACHE: dict[str, object] = {}
CACHE_HITS = 0
CACHE_MISSES = 0

def _bbox_key(south, west, north, east) -> str:
    rounded = [round(v, 2) for v in [south, west, north, east]]
    return hashlib.md5(json.dumps(rounded).encode()).hexdigest()

# ─── 2. MODELS & HELPERS ───

class RouteRequest(BaseModel):
    source_lat: float
    source_lon: float
    dest_lat: float
    dest_lon: float
    bbox: Optional[list[float]] = None

def haversine(lat1, lon1, lat2, lon2):
    R = 6371000  # metres
    p = math.pi / 180
    dl = (lat2 - lat1) * p
    dg = (lon2 - lon1) * p
    a = math.sin(dl / 2) ** 2 + math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin(dg / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))

def calculate_bearing(lat1, lon1, lat2, lon2):
    # Calculates bearing from point 1 to point 2 in degrees (0-360)
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlon = lon2 - lon1
    x = math.sin(dlon) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - (math.sin(lat1) * math.cos(lat2) * math.cos(dlon))
    initial_bearing = math.atan2(x, y)
    initial_bearing = math.degrees(initial_bearing)
    compass_bearing = (initial_bearing + 360) % 360
    return compass_bearing

def get_turn_info(u_lat, u_lon, v_lat, v_lon, w_lat, w_lon):
    if u_lat is None:
        return 0.0, 0, 0.0, 0.0
    b1 = calculate_bearing(u_lat, u_lon, v_lat, v_lon)
    b2 = calculate_bearing(v_lat, v_lon, w_lat, w_lon)
    diff = (b2 - b1) % 360
    if diff > 180: diff -= 360
    
    if -30 <= diff <= 30:
        turn_type, penalty, t_delay = 0, 0.0, 0.0
    elif -75 <= diff < -30:
        turn_type, penalty, t_delay = 1, 1.0, 2.0
    elif -160 <= diff < -75:
        turn_type, penalty, t_delay = 2, 2.0, 4.0
    elif 30 < diff <= 75:
        turn_type, penalty, t_delay = 3, 5.0, 2.0
    elif 75 < diff <= 160:
        turn_type, penalty, t_delay = 4, 8.0, 4.0
    else:
        turn_type, penalty, t_delay = 5, 20.0, 10.0
        
    return diff, turn_type, penalty, t_delay

def get_speed_m_s(highway):
    if highway in ['motorway', 'trunk', 'primary']: return 19.44
    elif highway in ['secondary', 'tertiary']: return 12.5
    else: return 6.94

def get_intersection_delay(G, node):
    hw = G.nodes[node].get('highway')
    if hw == 'traffic_signals': return 15.0
    elif hw == 'stop': return 5.0
    return 0.0

# ─── 2.5 ML ARCHITECTURE: RouteOptimizerNet ───
class RouteOptimizerNet(nn.Module):
    def __init__(self):
        super(RouteOptimizerNet, self).__init__()
        self.fc1 = nn.Linear(6, 16)
        
        self.head_traffic = nn.Linear(16, 1)
        self.head_prune = nn.Linear(16, 1)
        self.head_heuristic = nn.Linear(16, 1)

        self._initialize_sensible_defaults()

    def _initialize_sensible_defaults(self):
        with torch.no_grad():
            self.fc1.weight.fill_(0.0)
            self.fc1.bias.fill_(0.0)
            
            self.fc1.weight[0, 0] = 1.0
            self.fc1.weight[1, 1] = 1.0
            self.fc1.weight[2, 2] = 1.0
            self.fc1.weight[3, 3] = 1.0
            self.fc1.weight[4, 4] = 1.0
            self.fc1.weight[5, 5] = 1.0
            
            self.head_traffic.weight.fill_(0.0)
            self.head_traffic.weight[0, 1] = -2.0
            self.head_traffic.weight[0, 5] = 1.5
            self.head_traffic.bias.fill_(2.5)
            
            self.head_prune.weight.fill_(0.0)
            self.head_prune.weight[0, 2] = -4.0
            self.head_prune.weight[0, 5] = -2.0
            self.head_prune.bias.fill_(2.0)
            
            self.head_heuristic.weight.fill_(0.0)
            self.head_heuristic.weight[0, 3] = 0.2
            self.head_heuristic.bias.fill_(1.0)

    def forward(self, x):
        h = F.relu(self.fc1(x))
        traffic = 1.0 + 3.0 * torch.sigmoid(self.head_traffic(h))
        keep_prob = torch.sigmoid(self.head_prune(h))
        heuristic_adj = 0.8 + 0.7 * torch.sigmoid(self.head_heuristic(h))
        return traffic, keep_prob, heuristic_adj

def extract_edge_features(v_lat, v_lon, w_lat, w_lon, t_lat, t_lon, edge_data, turn_angle, turn_type):
    length = min(data.get('length', 1.0) for data in edge_data.values())
    length_norm = min(length / 1000.0, 1.0)
    
    highway = edge_data[0].get('highway', 'unclassified')
    if isinstance(highway, list): highway = highway[0]
    if highway in ['motorway', 'trunk', 'primary']: road_type = 1.0
    elif highway in ['secondary', 'tertiary']: road_type = 0.6
    else: road_type = 0.2
    
    bearing_edge = calculate_bearing(v_lat, v_lon, w_lat, w_lon)
    bearing_target = calculate_bearing(v_lat, v_lon, t_lat, t_lon)
    b_diff = abs(bearing_edge - bearing_target)
    if b_diff > 180: b_diff = 360 - b_diff
    bearing_delta_norm = b_diff / 180.0
    
    dist_to_goal = haversine(v_lat, v_lon, t_lat, t_lon)
    dist_to_goal_norm = min(dist_to_goal / 50000.0, 1.0)
    
    turn_angle_norm = abs(turn_angle) / 180.0
    turn_type_norm = turn_type / 5.0
    
    speed_m_s = get_speed_m_s(highway)
    
    return [length_norm, road_type, bearing_delta_norm, dist_to_goal_norm, turn_angle_norm, turn_type_norm], length, speed_m_s

def precompute_ml_edges(G, t_lat, t_lon, node_coords, ml_model):
    unique_edges = list(set((v, w) for v, w, k in G.edges(keys=True)))
    if not unique_edges: return {}, {}
    
    incoming = defaultdict(list)
    for u, v, k in G.edges(keys=True):
        incoming[v].append(u)
        
    transitions = []
    features_list = []
    base_lengths = []
    speeds = []
    turn_penalties = []
    turn_delays = []
    
    for v, w in unique_edges:
        edge_data = G[v][w]
        v_lat = node_coords[v]['y']; v_lon = node_coords[v]['x']
        w_lat = node_coords[w]['y']; w_lon = node_coords[w]['x']
        
        in_nodes = incoming[v] if incoming[v] else [None]
        
        for u in in_nodes:
            if u is None:
                u_lat, u_lon = None, None
            else:
                u_lat, u_lon = node_coords[u]['y'], node_coords[u]['x']
                
            turn_angle, turn_type, penalty, t_delay = get_turn_info(u_lat, u_lon, v_lat, v_lon, w_lat, w_lon)
            f, l, spd = extract_edge_features(v_lat, v_lon, w_lat, w_lon, t_lat, t_lon, edge_data, turn_angle, turn_type)
            
            transitions.append((u, v, w))
            features_list.append(f)
            base_lengths.append(l)
            speeds.append(spd)
            turn_penalties.append(penalty)
            turn_delays.append(t_delay)

    tensor_features = torch.tensor(features_list, dtype=torch.float32)
    with torch.no_grad():
        traffic, keep_prob, heur_adj = ml_model(tensor_features)
        
    traffic = traffic.view(-1).tolist()
    keep_prob = keep_prob.view(-1).tolist()
    heur_adj = heur_adj.view(-1).tolist()
    
    ml_cache = {}
    for i, (u, v, w) in enumerate(transitions):
        ml_cache[(u, v, w)] = (traffic[i], keep_prob[i], heur_adj[i], base_lengths[i], speeds[i], turn_penalties[i], turn_delays[i])
        
    run_metrics = {
        "total_edges_scored": len(unique_edges),
        "total_transitions_scored": len(transitions),
        "pruned_edges": sum(1 for p in keep_prob if p < 0.15),
        "max_traffic_penalty": round(max(traffic), 2) if traffic else 1.0,
        "avg_heuristic_adj": round(sum(heur_adj) / len(heur_adj), 2) if heur_adj else 1.0
    }
        
    return ml_cache, run_metrics

def dijkstra_tracked(G, source, target, node_coords):
    dist = {source: 0.0}; time_est = {source: 0.0}; turns_count = {source: 0}
    prev = {}; visited_order = []; visited_set = set()
    parent_at_visit = {}
    pq = [(0.0, source)]; nodes_explored = 0
    while pq:
        d, u = heapq.heappop(pq)
        if u in visited_set: continue
        visited_set.add(u); visited_order.append(u); nodes_explored += 1
        parent_at_visit[u] = prev.get(u)
        if u == target: break
        
        prev_u = prev.get(u)
        for v in G.neighbors(u):
            if v in visited_set: continue
            edge_data = G[u][v]
            w = min(data.get('length', 1.0) for data in edge_data.values())
            
            hw = edge_data[0].get('highway', 'unclassified')
            if isinstance(hw, list): hw = hw[0]
            spd = get_speed_m_s(hw)
            
            u_lat, u_lon = node_coords[u]['y'], node_coords[u]['x']
            v_lat, v_lon = node_coords[v]['y'], node_coords[v]['x']
            pu_lat = node_coords[prev_u]['y'] if prev_u else None
            pu_lon = node_coords[prev_u]['x'] if prev_u else None
                
            _, turn_type, turn_penalty, t_delay = get_turn_info(pu_lat, pu_lon, u_lat, u_lon, v_lat, v_lon)
            
            new_dist = d + w
            if new_dist < dist.get(v, float('inf')):
                dist[v] = new_dist
                time_est[v] = time_est[u] + (w / spd) + t_delay + get_intersection_delay(G, u)
                turns_count[v] = turns_count[u] + (1 if turn_type > 0 else 0)
                prev[v] = u; heapq.heappush(pq, (new_dist, v))
                
    if target not in visited_set: return [], float('inf'), nodes_explored, visited_order, parent_at_visit, 0.0, 0
    path = []; node = target
    while node is not None: path.append(node); node = prev.get(node)
    path.reverse()
    return path, dist.get(target, float('inf')), nodes_explored, visited_order, parent_at_visit, time_est.get(target, 0.0), turns_count.get(target, 0)

def astar_tracked(G, source, target, node_coords, ml_cache):
    t_lat = node_coords[target]['y']; t_lon = node_coords[target]['x']
    def h(u): return haversine(node_coords[u]['y'], node_coords[u]['x'], t_lat, t_lon)
    dist = {source: 0.0}; time_est = {source: 0.0}; turns_count = {source: 0}
    prev = {}; visited_order = []; visited_set = set()
    parent_at_visit = {}
    pq = [(h(source), 0.0, source)]; nodes_explored = 0
    
    nodes_pruned = 0
    total_traffic_penalty = 0.0
    edges_evaluated = 0

    while pq:
        _, g, u = heapq.heappop(pq)
        if u in visited_set: continue
        visited_set.add(u); visited_order.append(u); nodes_explored += 1
        parent_at_visit[u] = prev.get(u)
        if u == target: break
        
        prev_u = prev.get(u)
        for v in G.neighbors(u):
            if v in visited_set: continue
            
            # --- ML Inference from Cache ---
            if (prev_u, u, v) in ml_cache:
                traffic_val, keep_val, heur_val, base_length, spd, turn_pen, t_delay = ml_cache[(prev_u, u, v)]
            elif (None, u, v) in ml_cache:
                traffic_val, keep_val, heur_val, base_length, spd, turn_pen, t_delay = ml_cache[(None, u, v)]
            else:
                base_length = min(data.get('length', 1.0) for data in G[u][v].values())
                traffic_val, keep_val, heur_val, spd, turn_pen, t_delay = 1.0, 1.0, 1.0, 12.5, 0.0, 0.0
            
            edges_evaluated += 1
            if keep_val < 0.15:
                nodes_pruned += 1
                continue
                
            total_traffic_penalty += traffic_val
            cost_weight = (base_length * traffic_val) + (turn_pen * 25.0)
            ng = g + cost_weight
            
            if ng < dist.get(v, float('inf')):
                dist[v] = ng; prev[v] = u
                time_est[v] = time_est[u] + (base_length / spd) + t_delay + get_intersection_delay(G, u)
                turns_count[v] = turns_count[u] + (1 if turn_pen > 0 else 0)
                adjusted_h = h(v) * heur_val
                heapq.heappush(pq, (ng + adjusted_h, ng, v))
                
    if target not in visited_set: return [], float('inf'), nodes_explored, visited_order, parent_at_visit, nodes_pruned, 1.0, 0.0, 0
    path = []; node = target
    while node is not None: path.append(node); node = prev.get(node)
    path.reverse()
    
    avg_traffic = total_traffic_penalty / max(1, edges_evaluated)
    return path, dist.get(target, float('inf')), nodes_explored, visited_order, parent_at_visit, nodes_pruned, avg_traffic, time_est.get(target, 0.0), turns_count.get(target, 0)

def node_to_coord(G, node_id):
    data = G.nodes[node_id]
    return {"lat": data['y'], "lon": data['x'], "id": str(node_id)}

def path_to_coords(G, path): return [node_to_coord(G, n) for n in path]

def sample_visited_paths(G, visited, parent_at_visit, target, node_coords, cap=300):
    t_lat = node_coords[target]['y']; t_lon = node_coords[target]['x']
    
    progressive = []
    min_dist = float('inf')
    for u in visited:
        d = haversine(node_coords[u]['y'], node_coords[u]['x'], t_lat, t_lon)
        if d < min_dist:
            min_dist = d
            progressive.append(u)
            
    if visited and visited[-1] not in progressive:
        progressive.append(visited[-1])
        
    if len(progressive) <= cap: sampled = progressive
    else:
        step = max(1, len(progressive) // cap); sampled = progressive[::step][:cap]
    
    paths = []
    for node in sampled:
        path = []
        curr = node
        while curr is not None:
            path.append(curr)
            curr = parent_at_visit.get(curr)
        path.reverse()
        paths.append([node_to_coord(G, n) for n in path])
    return paths

# ─── 3. ENDPOINTS ───

@app.post("/find-route")
def find_route(req: RouteRequest):
    global CACHE_HITS, CACHE_MISSES
    src_lat, src_lon = req.source_lat, req.source_lon
    dst_lat, dst_lon = req.dest_lat, req.dest_lon

    print(f"DEBUG: Finding route from ({src_lat}, {src_lon}) to ({dst_lat}, {dst_lon})")

    # ── 1. Check distance ──
    dist_km = haversine(src_lat, src_lon, dst_lat, dst_lon) / 1000
    if dist_km > 50:
        print(f"ERROR: Distance too large ({dist_km:.1f}km)")
        raise HTTPException(status_code=400, detail=f"Distance is {dist_km:.1f}km. Visualization limit is 50km.")

    # ── 2. The padding (radius) logic ──
    # PAD = 0.005 degrees is approx 500 - 600 meters.
    # Reduce this value to make the graph smaller/tighter.
    PAD = 0.005  
    
    # Calculate center and required radius to cover both points + PAD
    center_lat = (src_lat + dst_lat) / 2
    center_lon = (src_lon + dst_lon) / 2
    # Distance from center to one of the points + extra buffer
    search_dist = (haversine(center_lat, center_lon, src_lat, src_lon)) + 1000 

    print(f"DEBUG: Searching with radius {search_dist:.0f}m around ({center_lat:.4f}, {center_lon:.4f})")

    # Generate a cache key based on rounded center and distance
    bbox_key = hashlib.md5(f"{round(center_lat,3)}{round(center_lon,3)}{round(search_dist,-2)}".encode()).hexdigest()

    if bbox_key in GRAPH_CACHE:
        CACHE_HITS += 1; G = GRAPH_CACHE[bbox_key]; cache_used = True
    else:
        CACHE_MISSES += 1
        try:
            # Using graph_from_point is often more robust than graph_from_bbox
            G = ox.graph_from_point((center_lat, center_lon), dist=search_dist, network_type='drive', simplify=True)
            G = ox.distance.add_edge_lengths(G)
            GRAPH_CACHE[bbox_key] = G; cache_used = False
        except Exception as e:
            print(f"ERROR: OSMnx failed: {e}")
            raise HTTPException(status_code=500, detail=str(e))

    src_node = ox.nearest_nodes(G, src_lon, src_lat)
    dst_node = ox.nearest_nodes(G, dst_lon, dst_lat)
    node_coords = {n: G.nodes[n] for n in G.nodes()}

    t0 = time.perf_counter(); dp, dc, dn, dv, dprev, d_time_est, d_turns = dijkstra_tracked(G, src_node, dst_node, node_coords); dt = (time.perf_counter()-t0)*1000
    
    ml_model = RouteOptimizerNet()
    ml_model.eval()
    
    t_pre = time.perf_counter()
    ml_cache, run_metrics = precompute_ml_edges(G, dst_lat, dst_lon, node_coords, ml_model)
    ml_time = (time.perf_counter() - t_pre) * 1000
    
    t1 = time.perf_counter(); mp, mc, mn, mv, mprev, pruned_count, avg_traffic, m_time_est, m_turns = astar_tracked(G, src_node, dst_node, node_coords, ml_cache); mt = (time.perf_counter()-t1)*1000
    
    # Merge run metrics
    run_metrics["inference_time_ms"] = round(ml_time, 2)
    run_metrics["avg_traffic_multiplier"] = round(avg_traffic, 2)

    return {
        "dijkstra": {"path": path_to_coords(G, dp), "cost_m": round(dc, 1), "nodes_explored": dn, "time_ms": round(dt, 3), "visited_paths": sample_visited_paths(G, dv, dprev, dst_node, node_coords), "eta_sec": round(d_time_est, 1), "turns": d_turns},
        "ml_astar": {"path": path_to_coords(G, mp), "cost_m": round(mc, 1), "nodes_explored": mn, "time_ms": round(mt, 3), "visited_paths": sample_visited_paths(G, mv, mprev, dst_node, node_coords), "eta_sec": round(m_time_est, 1), "turns": m_turns},
        "improvement": {"speed_pct": round(abs(((dt-mt)/dt)*100), 1) if dt > 0 else 0, "nodes_saved": max(0, dn-mn), "dijkstra_faster": dt < mt, "time_saved_sec": round(d_time_est - m_time_est, 1)},
        "ml_stats": run_metrics,
        "cache": {"used": cache_used, "total_hits": CACHE_HITS, "total_misses": CACHE_MISSES},
    }

@app.get("/health")
def health(): return {"status": "ok"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
