import time
import json
import tracemalloc
import random
import os
import networkx as nx
import osmnx as ox
from main import (
    haversine, RouteOptimizerNet, dijkstra_tracked, astar_tracked, precompute_ml_edges
)

def run_benchmarks(num_pairs=5, city="Connaught Place, New Delhi, India"):
    G = ox.graph_from_place(city, network_type='drive')
    G = ox.distance.add_edge_lengths(G)
    node_coords = {n: G.nodes[n] for n in G.nodes()}
    nodes = list(G.nodes())
    
    ml_model = RouteOptimizerNet()
    ml_model.eval()
    
    results = []
    
    for i in range(num_pairs):
        src, dst = random.sample(nodes, 2)
        try:
            while not nx.has_path(G, src, dst):
                src, dst = random.sample(nodes, 2)
        except Exception:
            pass
            
        print(f"Benchmarking pair {i+1}/{num_pairs}")
        
        # 1. Dijkstra
        tracemalloc.start()
        t0 = time.perf_counter()
        dp, dc, dn, dv, dprev, d_time_est, d_turns = dijkstra_tracked(G, src, dst, node_coords)
        dt = (time.perf_counter() - t0) * 1000
        d_mem = tracemalloc.get_traced_memory()[1] / 1024
        tracemalloc.stop()
        
        # 2. Standard A*
        tracemalloc.start()
        t0 = time.perf_counter()
        ap, ac, an, av, aprev, apruned, a_traffic, a_time_est, a_turns = astar_tracked(G, src, dst, node_coords, {})
        at = (time.perf_counter() - t0) * 1000
        a_mem = tracemalloc.get_traced_memory()[1] / 1024
        tracemalloc.stop()
        
        # 3. Turn-Optimized ML A*
        tracemalloc.start()
        t0 = time.perf_counter()
        ml_cache, _ = precompute_ml_edges(G, node_coords[dst]['y'], node_coords[dst]['x'], node_coords, ml_model)
        mp, mc, mn, mv, mprev, mpruned, m_traffic, m_time_est, m_turns = astar_tracked(G, src, dst, node_coords, ml_cache)
        mt = (time.perf_counter() - t0) * 1000
        m_mem = tracemalloc.get_traced_memory()[1] / 1024
        tracemalloc.stop()
        
        results.append({
            "pair": i + 1,
            "dijkstra": {"nodes_explored": dn, "cost_m": round(dc,2), "eta_sec": round(d_time_est,2), "turns": d_turns, "time_ms": round(dt,2), "mem_kb": round(d_mem,2)},
            "astar": {"nodes_explored": an, "cost_m": round(ac,2), "eta_sec": round(a_time_est,2), "turns": a_turns, "time_ms": round(at,2), "mem_kb": round(a_mem,2)},
            "ml_astar": {"nodes_explored": mn, "cost_m": round(mc,2), "eta_sec": round(m_time_est,2), "turns": m_turns, "time_ms": round(mt,2), "mem_kb": round(m_mem,2)}
        })
        
    with open('benchmark_report.json', 'w') as f:
        json.dump(results, f, indent=4)
        
    print("Benchmark complete. Report saved to benchmark_report.json")

if __name__ == "__main__":
    run_benchmarks(2)
