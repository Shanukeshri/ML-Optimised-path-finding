import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import 'leaflet/dist/leaflet.css';

const API = 'http://localhost:5001';

// ── tiny debounce ──────────────────────────────────────────────
function useDebounce(fn, delay) {
  const t = useRef(null);
  return useCallback((...args) => {
    clearTimeout(t.current);
    t.current = setTimeout(() => fn(...args), delay);
  }, [fn, delay]);
}

import L from 'leaflet';

// ── Leaflet map tile config ────────────────────────────────────
const TILE_LAYERS = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles © Esri',
  },
  streets: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
  },
};

// ── Component ──────────────────────────────────────────────────
export default function RouteFinderMap() {
  const mapRef         = useRef(null);
  const leafletMap     = useRef(null);
  const tileLayerRef   = useRef(null);
  const hybridLayerRef = useRef(null);
  const pathLayersRef  = useRef([]);       // permanent layers (paths, markers)
  const vizLayersRef   = useRef([]);       // temporary animation dots

  const [mapType, setMapType] = useState('satellite');
  const [srcQuery, setSrcQuery] = useState('');
  const [dstQuery, setDstQuery] = useState('');
  const [srcResults, setSrcResults] = useState([]);
  const [dstResults, setDstResults] = useState([]);
  const [source,      setSource]      = useState(null);
  const [destination, setDestination] = useState(null);

  // Phase: null | 'fetching' | 'dijkstra' | 'ml' | 'done'
  const [phase, setPhase] = useState(null);
  const [dijkstraResult, setDijkstraResult] = useState(null);
  const [mlResult,       setMlResult]       = useState(null);
  const [improvement,    setImprovement]    = useState(null);
  const [cacheInfo,      setCacheInfo]      = useState(null);
  const [mlStats,        setMlStats]        = useState(null);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  // ── Init Leaflet ─────────────────────────────────────────────
  useEffect(() => {
    if (!leafletMap.current) {
        const map = L.map(mapRef.current, { zoomControl: true }).setView([20, 78], 5);
        tileLayerRef.current = L.tileLayer(TILE_LAYERS.satellite.url, {
          attribution: TILE_LAYERS.satellite.attribution, maxZoom: 19,
        }).addTo(map);
        hybridLayerRef.current = L.tileLayer(
          'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
          { opacity: 0.4, maxZoom: 19 }
        ).addTo(map);
        leafletMap.current = map;
      }

    return () => {
      if (leafletMap.current) { leafletMap.current.remove(); leafletMap.current = null; }
    };
  }, []);

  // ── Switch map type ──────────────────────────────────────────
  useEffect(() => {
    if (!L || !leafletMap.current || !tileLayerRef.current) return;
    const map = leafletMap.current;
    map.removeLayer(tileLayerRef.current);
    if (hybridLayerRef.current) map.removeLayer(hybridLayerRef.current);

    if (mapType === 'satellite') {
      tileLayerRef.current = L.tileLayer(TILE_LAYERS.satellite.url, {
        attribution: TILE_LAYERS.satellite.attribution, maxZoom: 19,
      }).addTo(map);
      hybridLayerRef.current = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { opacity: 0.4, maxZoom: 19 }
      ).addTo(map);
    } else {
      tileLayerRef.current = L.tileLayer(TILE_LAYERS.streets.url, {
        attribution: TILE_LAYERS.streets.attribution, maxZoom: 19,
      }).addTo(map);
      hybridLayerRef.current = null;
    }
  }, [mapType]);

  // ── Search helpers ───────────────────────────────────────────
  const searchPlaces = async (q, setter) => {
    if (!q || q.length < 3) { setter([]); return; }
    try {
      const r = await axios.get(`${API}/api/geocode/search`, { params: { q, limit: 5 } });
      setter(r.data);
    } catch { setter([]); }
  };
  const debouncedSrc = useDebounce((q) => searchPlaces(q, setSrcResults), 400);
  const debouncedDst = useDebounce((q) => searchPlaces(q, setDstResults), 400);

  const pickSource = (r) => {
    const s = { lat: parseFloat(r.lat), lon: parseFloat(r.lon), name: r.display_name };
    setSource(s); setSrcQuery(r.display_name); setSrcResults([]);
    if (leafletMap.current && L) leafletMap.current.setView([s.lat, s.lon], 14);
  };
  const pickDest = (r) => {
    const d = { lat: parseFloat(r.lat), lon: parseFloat(r.lon), name: r.display_name };
    setDestination(d); setDstQuery(r.display_name); setDstResults([]);
  };

  // ── Layer management ─────────────────────────────────────────
  const clearViz = () => {
    if (leafletMap.current) vizLayersRef.current.forEach(l => leafletMap.current.removeLayer(l));
    vizLayersRef.current = [];
  };
  const clearPaths = () => {
    if (leafletMap.current) pathLayersRef.current.forEach(l => leafletMap.current.removeLayer(l));
    pathLayersRef.current = [];
  };

  // ── Animate visited nodes on the map ─────────────────────────
  // visitedPaths: [[{lat, lon}, ...], ...] — array of paths from root to current node
  // color: line color, msPerNode: delay between updates
  const animateVisited = (visitedPaths, color, msPerNode = 12) => {
    return new Promise((resolve) => {
      if (!L || !leafletMap.current || !visitedPaths?.length) { resolve(); return; }
      
      const polyline = L.polyline([], {
        color: color,
        weight: 5,
        opacity: 0.9,
      }).addTo(leafletMap.current);
      vizLayersRef.current.push(polyline);
      
      let i = 0;
      const tick = () => {
        if (i >= visitedPaths.length) { resolve(); return; }
        
        // Update the polyline to show the path from start to the current node
        const pathCoords = visitedPaths[i].map(p => [p.lat, p.lon]);
        polyline.setLatLngs(pathCoords);
        
        i++;
        setTimeout(tick, msPerNode);
      };
      tick();
    });
  };

  // ── Draw final path line ─────────────────────────────────────
  const drawPath = (pathCoords, color, dashArray = '') => {
    if (!L || !leafletMap.current || !pathCoords?.length) return;
    const latlngs = pathCoords.map(p => [p.lat, p.lon]);
    const line = L.polyline(latlngs, {
      color, weight: 5, opacity: 0.9, dashArray,
    }).addTo(leafletMap.current);
    pathLayersRef.current.push(line);
  };

  const addMarker = (lat, lon, label, color) => {
    if (!L || !leafletMap.current) return;
    const icon = L.divIcon({
      className: '',
      html: `<div style="background:${color};width:16px;height:16px;border-radius:50%;border:3px solid white;box-shadow:0 0 10px ${color}88"></div>`,
      iconSize: [16, 16], iconAnchor: [8, 8],
    });
    const m = L.marker([lat, lon], { icon }).addTo(leafletMap.current);
    m.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10] });
    pathLayersRef.current.push(m);
  };

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // ── Main route find ──────────────────────────────────────────
  const findRoute = async () => {
    let finalSource = source;
    let finalDest = destination;

    if (!finalSource && srcResults.length > 0) {
      finalSource = { lat: parseFloat(srcResults[0].lat), lon: parseFloat(srcResults[0].lon), name: srcResults[0].display_name };
      setSource(finalSource); setSrcQuery(finalSource.name); setSrcResults([]);
    }
    if (!finalDest && dstResults.length > 0) {
      finalDest = { lat: parseFloat(dstResults[0].lat), lon: parseFloat(dstResults[0].lon), name: dstResults[0].display_name };
      setDestination(finalDest); setDstQuery(finalDest.name); setDstResults([]);
    }

    if (!finalSource || !finalDest) {
      setError('Please select both source and destination from the dropdown list.');
      return;
    }
    setError('');
    setLoading(true);
    clearPaths();
    clearViz();
    setDijkstraResult(null); setMlResult(null); setImprovement(null); setCacheInfo(null); setMlStats(null);
    setPhase('fetching');

    // Zoom to area of interest immediately before waiting for API
    if (leafletMap.current) {
      leafletMap.current.fitBounds(
        L.latLngBounds([
          [finalSource.lat, finalSource.lon],
          [finalDest.lat, finalDest.lon]
        ]),
        { padding: [60, 60], maxZoom: 15 }
      );
    }

    try {
      const bbox = [
        Math.min(finalSource.lat, finalDest.lat) - 0.01,
        Math.min(finalSource.lon, finalDest.lon) - 0.01,
        Math.max(finalSource.lat, finalDest.lat) + 0.01,
        Math.max(finalSource.lon, finalDest.lon) + 0.01,
      ];

      // Fetch from backend (OSRM graph + ML pathfinding)
      const result = await axios.post(`${API}/api/route/find`, {
        source_lat: finalSource.lat, source_lon: finalSource.lon,
        dest_lat: finalDest.lat, dest_lon: finalDest.lon,
        bbox,
      }, { timeout: 3000000 });

      const data = result.data;

      if (!data.dijkstra || !data.ml_astar) {
        setError('No route found. Try different locations.');
        setPhase(null); setLoading(false); return;
      }

      // Fit map to the route area immediately
      const allPts = [...(data.dijkstra?.path || []), ...(data.ml_astar?.path || [])];
      if (allPts.length > 1 && leafletMap.current) {
        leafletMap.current.fitBounds(
          L.latLngBounds(allPts.map(p => [p.lat, p.lon])),
          { padding: [60, 60], maxZoom: 15 }
        );
      }

      // Place source + dest markers
      addMarker(source.lat, source.lon, 'Start', '#38bdf8');
      addMarker(destination.lat, destination.lon, 'End', '#f97316');

      // ── Phase 1: Traditional Method ─────────────────────────────────────
      setPhase('dijkstra');
      await animateVisited(data.dijkstra.visited_paths, '#1e3a8a', 12); // dark blue path
      drawPath(data.dijkstra.path, '#1e3a8a', '10 5');                  // dashed dark blue path
      setDijkstraResult(data.dijkstra);
      await sleep(1800);

      // Clear exploration dots before ML run
      clearViz();

      // ── Phase 2: ML Optimised ────────────────────────────────────────
      setPhase('ml');
      await animateVisited(data.ml_astar.visited_paths, '#1e3a8a', 12); // dark blue path
      drawPath(data.ml_astar.path, '#1e3a8a');                           // solid dark blue path
      setMlResult(data.ml_astar);
      await sleep(1800);

      // ── Phase 3: Show comparison ──────────────────────────────
      setImprovement(data.improvement);
      setCacheInfo(data.cache);
      setMlStats(data.ml_stats);
      setPhase('done');

    } catch (e) {
      setError('Route finding failed: ' + (e.response?.data?.error || e.message));
      setPhase(null);
    }
    setLoading(false);
  };

  // ── UI ───────────────────────────────────────────────────────
  return (
    <div className="relative w-full flex flex-col" style={{ height: 'calc(100vh - 64px)' }}>

      {/* ── Top search bar ── */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1000] w-full max-w-2xl px-4">
        <div className="bg-[#0d1424]/90 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
            {/* Source */}
            <div className="relative">
              <label className="text-xs text-sky-400 font-semibold mb-1 block">📍 Source</label>
              <input
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:border-sky-500 transition"
                placeholder="Search source place..."
                value={srcQuery}
                onChange={e => { setSrcQuery(e.target.value); debouncedSrc(e.target.value); }}
              />
              {srcResults.length > 0 && (
                <ul className="absolute top-full left-0 right-0 mt-1 bg-[#141b2d] border border-white/10 rounded-xl overflow-hidden z-50 shadow-xl max-h-48 overflow-y-auto">
                  {srcResults.map((r, i) => (
                    <li key={i}
                      className="px-3 py-2 text-xs text-white/80 hover:bg-sky-600/30 cursor-pointer border-b border-white/5 last:border-0"
                      onClick={() => pickSource(r)}>
                      {r.display_name}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Destination */}
            <div className="relative">
              <label className="text-xs text-orange-400 font-semibold mb-1 block">🏁 Destination</label>
              <input
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:border-orange-500 transition"
                placeholder="Search destination place..."
                value={dstQuery}
                onChange={e => { setDstQuery(e.target.value); debouncedDst(e.target.value); }}
              />
              {dstResults.length > 0 && (
                <ul className="absolute top-full left-0 right-0 mt-1 bg-[#141b2d] border border-white/10 rounded-xl overflow-hidden z-50 shadow-xl max-h-48 overflow-y-auto">
                  {dstResults.map((r, i) => (
                    <li key={i}
                      className="px-3 py-2 text-xs text-white/80 hover:bg-orange-600/30 cursor-pointer border-b border-white/5 last:border-0"
                      onClick={() => pickDest(r)}>
                      {r.display_name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            <button
              id="find-route-btn"
              onClick={findRoute}
              disabled={loading}
              className="flex-1 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 disabled:opacity-40 text-white font-bold py-2 rounded-xl text-sm transition-all active:scale-95 shadow-lg shadow-sky-500/30"
            >
              {loading ? '⚡ Visualising...' : '🔍 Find Route'}
            </button>
            <button
              id="map-type-btn"
              onClick={() => setMapType(t => t === 'satellite' ? 'streets' : 'satellite')}
              className="bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-all"
            >
              {mapType === 'satellite' ? '🗺 Streets' : '🛰 Satellite'}
            </button>
          </div>

          {error && <p className="mt-2 text-red-400 text-xs">{error}</p>}
        </div>
      </div>

      {/* ── Right-side floating live panel (replaces fullscreen overlay) ── */}
      {phase && (
        <div className="absolute top-4 right-4 z-[1000] w-72">
          <div className="bg-[#0d1424]/95 backdrop-blur-xl border border-white/10 rounded-2xl p-5 shadow-2xl space-y-3">

            {/* Fetching state */}
            {phase === 'fetching' && (
              <div className="text-center py-2">
                <div className="text-white font-bold text-sm mb-1">🌐 Building Road Graph…</div>
                <div className="text-white/40 text-xs">Fetching route from OSRM</div>
                <div className="mt-3 flex justify-center gap-1">
                  {[0,1,2].map(i => (
                    <div key={i} className="w-2 h-2 rounded-full bg-sky-500 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                  ))}
                </div>
              </div>
            )}

            {/* Algorithm header */}
            {phase !== 'fetching' && (
              <div className="text-center">
                <div className="text-white font-black text-base leading-tight">
                  {phase === 'dijkstra' && <><span className="text-sky-400">⏱</span> Traditional Method</>}
                  {phase === 'ml'       && <><span className="text-green-400">🧠</span> ML Optimised Approach</>}
                  {phase === 'done'     && <><span className="text-purple-400">✅</span> Comparison Complete</>}
                </div>
                <div className="text-white/40 text-xs mt-0.5">
                  {phase === 'dijkstra' && 'Traditional Method — exploring all shortest paths on map'}
                  {phase === 'ml'       && 'ML Optimised — guided search on map'}
                  {phase === 'done'     && 'Both paths drawn on map'}
                </div>
              </div>
            )}

            {/* Traditional Method card */}
            {phase !== 'fetching' && (
              <div className={`rounded-xl p-3 border transition-all ${phase === 'dijkstra' ? 'border-sky-500 bg-sky-500/10' : 'border-white/10 bg-white/5'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-5 h-0.5 bg-sky-400 border-dashed border-t-2 border-sky-400 inline-block"></span>
                  <span className="text-sky-400 font-bold text-xs">Traditional Method</span>
                </div>
                {phase === 'dijkstra' && !dijkstraResult && (
                  <div className="flex gap-1 mt-1">
                    {[0,1,2].map(i => (
                      <div key={i} className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                    ))}
                  </div>
                )}
                {dijkstraResult && (
                  <div className="text-xs text-white/60 space-y-0.5 mt-1">
                    <div className="flex justify-between"><span>Compute Time:</span><span className="font-mono text-white">{dijkstraResult.time_ms.toFixed(3)} ms</span></div>
                    <div className="flex justify-between"><span>Nodes:</span><span className="font-mono text-white">{dijkstraResult.nodes_explored}</span></div>
                    <div className="flex justify-between"><span>Distance:</span><span className="font-mono text-white">{(dijkstraResult.cost_m / 1000).toFixed(2)} km</span></div>
                    <div className="flex justify-between"><span>Est. Travel Time:</span><span className="font-mono text-white">{Math.round(dijkstraResult.eta_sec / 60)} mins</span></div>
                    <div className="flex justify-between"><span>Turns:</span><span className="font-mono text-white">{dijkstraResult.turns}</span></div>
                  </div>
                )}
              </div>
            )}

            {/* ML Optimised card — shown after traditional method finishes */}
            {(phase === 'ml' || phase === 'done') && (
              <div className={`rounded-xl p-3 border transition-all ${phase === 'ml' ? 'border-green-500 bg-green-500/10' : 'border-white/10 bg-white/5'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-5 h-0.5 bg-green-400 inline-block"></span>
                  <span className="text-green-400 font-bold text-xs">ML Optimised</span>
                </div>
                {phase === 'ml' && !mlResult && (
                  <div className="flex gap-1 mt-1">
                    {[0,1,2].map(i => (
                      <div key={i} className="w-1.5 h-1.5 rounded-full bg-green-400 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                    ))}
                  </div>
                )}
                {mlResult && (
                  <div className="text-xs text-white/60 space-y-0.5 mt-1">
                    <div className="flex justify-between"><span>Compute Time:</span><span className="font-mono text-white">{mlResult.time_ms.toFixed(3)} ms</span></div>
                    <div className="flex justify-between"><span>Nodes:</span><span className="font-mono text-white">{mlResult.nodes_explored}</span></div>
                    <div className="flex justify-between"><span>Distance:</span><span className="font-mono text-white">{(mlResult.cost_m / 1000).toFixed(2)} km</span></div>
                    <div className="flex justify-between"><span>Est. Travel Time:</span><span className="font-mono text-white">{Math.round(mlResult.eta_sec / 60)} mins</span></div>
                    <div className="flex justify-between"><span>Turns:</span><span className="font-mono text-white">{mlResult.turns}</span></div>
                  </div>
                )}
              </div>
            )}

            {/* Comparison banner */}
            {phase === 'done' && improvement && (
              <div className="rounded-xl p-4 bg-gradient-to-r from-purple-600/20 to-pink-600/20 border border-purple-500/30">
                <div className="text-xl font-black text-white text-center">
                  {improvement.dijkstra_faster
                    ? `Traditional Method ${improvement.speed_pct}% faster`
                    : `ML Optimised ${improvement.speed_pct}% faster`}
                </div>
                <div className="text-white/50 text-xs mt-0.5 text-center mb-4 space-y-1">
                  <div>{improvement.nodes_saved} fewer nodes explored by ML Optimised</div>
                  {improvement.time_saved_sec > 0 && (
                    <div className="text-green-400">Save {Math.round(improvement.time_saved_sec / 60)} mins of driving time</div>
                  )}
                </div>
                
                {/* Dynamic Run Metrics */}
                {mlStats && (
                  <div className="mt-3 pt-3 border-t border-white/10">
                    <div className="text-xs font-bold text-purple-300 mb-2 uppercase tracking-wide flex items-center justify-center gap-1">
                      Dynamic ML Run Diagnostics
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      <div className="flex justify-between text-gray-300"><span>Graph Edges Scored:</span><span className="font-mono text-white">{mlStats.total_edges_scored}</span></div>
                      <div className="flex justify-between text-gray-300"><span>Batch Inference Time:</span><span className="font-mono text-purple-400">{mlStats.inference_time_ms} ms</span></div>
                      
                      <div className="flex justify-between text-gray-300"><span>Useless Edges Pruned:</span><span className="font-mono text-red-400">{mlStats.pruned_edges}</span></div>
                      <div className="flex justify-between text-gray-300"><span>Max Traffic Penalty:</span><span className="font-mono text-orange-400">{mlStats.max_traffic_penalty}x</span></div>
                      
                      <div className="flex justify-between text-gray-300"><span>Avg Traffic Mult:</span><span className="font-mono text-yellow-400">{mlStats.avg_traffic_multiplier}x</span></div>
                      <div className="flex justify-between text-gray-300"><span>Avg Heuristic Adj:</span><span className="font-mono text-green-400">{mlStats.avg_heuristic_adj}x</span></div>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      )}

      {/* ── The Map ── */}
      <div ref={mapRef} className="flex-1 w-full" style={{ zIndex: 0 }} />
    </div>
  );
}
