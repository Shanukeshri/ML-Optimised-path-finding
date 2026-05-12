const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const axios = require('axios');
const morgan = require('morgan');
const promClient = require('prom-client');

const app = express();
const PORT = process.env.PORT || 5001;
const ML_API_URL = process.env.ML_API_URL || 'http://localhost:8000';
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';

// ─────────────────────────────────────────────────────
// Prometheus metrics
// ─────────────────────────────────────────────────────
const register = new promClient.Registry();
promClient.collectDefaultMetrics({ register });

const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_ms',
  help: 'Duration of HTTP requests in ms',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 5000, 10000],
  registers: [register],
});

const routeRequestsTotal = new promClient.Counter({
  name: 'route_requests_total',
  help: 'Total route-finding requests',
  labelNames: ['cache_used'],
  registers: [register],
});

const etaImprovement = new promClient.Summary({
  name: 'eta_improvement_seconds',
  help: 'ETA improvement of ML A* over Dijkstra in seconds',
  registers: [register],
});

const nodeExplorationReduction = new promClient.Summary({
  name: 'node_exploration_reduction',
  help: 'Number of nodes saved by ML A*',
  registers: [register],
});

const routeComputationLatency = new promClient.Histogram({
  name: 'route_computation_latency_ms',
  help: 'Latency of ML A* route computation',
  registers: [register],
});

const turnPenaltySavings = new promClient.Summary({
  name: 'turn_penalty_savings',
  help: 'Number of turns saved by ML A*',
  registers: [register],
});

const inferenceLatency = new promClient.Summary({
  name: 'ml_inference_latency_ms',
  help: 'Latency of ML precomputation/inference in ms',
  registers: [register],
});

app.use(cors());
app.use(bodyParser.json({ limit: '5mb' }));
app.use(morgan('dev'));

app.use((req, res, next) => {
  const end = httpRequestDuration.startTimer({ method: req.method, route: req.path });
  res.on('finish', () => end({ status_code: res.statusCode }));
  next();
});

// ─────────────────────────────────────────────────────
// Metrics
// ─────────────────────────────────────────────────────
app.get('/metrics', async (req, res) => {
  res.setHeader('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// ─────────────────────────────────────────────────────
// Geocoding (Nominatim)
// ─────────────────────────────────────────────────────
app.get('/api/geocode/search', async (req, res) => {
  try {
    const { q, limit = 5 } = req.query;
    const response = await axios.get(`${NOMINATIM_BASE}/search`, {
      params: { q, format: 'json', limit, addressdetails: 1 },
      headers: { 'User-Agent': 'DAA-RouteViz/1.0' },
    });
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: 'Geocoding failed', detail: error.message });
  }
});

// ─────────────────────────────────────────────────────
// Route-finding → ML API (osmnx handles the road graph)
// ─────────────────────────────────────────────────────
app.post('/api/route/find', async (req, res) => {
  try {
    const { source_lat, source_lon, dest_lat, dest_lon } = req.body;

    if (!source_lat || !source_lon || !dest_lat || !dest_lon) {
      return res.status(400).json({ error: 'Missing source or destination coordinates' });
    }

    // Forward to ML API — it downloads the real road network via osmnx
    const mlRes = await axios.post(`${ML_API_URL}/find-route`, {
      source_lat, source_lon, dest_lat, dest_lon,
    }, { timeout: 60000 }); // 60s timeout for first-time graph downloads

    routeRequestsTotal.inc({ cache_used: mlRes.data?.cache?.used ? 'true' : 'false' });
    
    if (mlRes.data?.improvement) {
      const imp = mlRes.data.improvement;
      if (imp.time_saved_sec !== undefined) etaImprovement.observe(imp.time_saved_sec);
      if (imp.nodes_saved !== undefined) nodeExplorationReduction.observe(imp.nodes_saved);
    }
    if (mlRes.data?.ml_stats?.inference_time_ms !== undefined) {
      inferenceLatency.observe(mlRes.data.ml_stats.inference_time_ms);
    }
    if (mlRes.data?.ml_astar?.time_ms !== undefined) {
      routeComputationLatency.observe(mlRes.data.ml_astar.time_ms);
    }
    if (mlRes.data?.dijkstra?.turns !== undefined && mlRes.data?.ml_astar?.turns !== undefined) {
      const turnsSaved = mlRes.data.dijkstra.turns - mlRes.data.ml_astar.turns;
      turnPenaltySavings.observe(turnsSaved);
    }

    res.json(mlRes.data);

  } catch (error) {
    console.error('Route find error:', error.response?.data || error.message);
    const status = error.response?.status || 500;
    const detail = error.response?.data?.detail || error.message;
    res.status(status).json({ error: 'Route finding failed', detail });
  }
});

// Cache stats / clear
app.get('/api/cache/stats', async (req, res) => {
  try { res.json((await axios.get(`${ML_API_URL}/cache/stats`)).data); }
  catch (e) { res.status(500).json({ error: 'Cache stats failed' }); }
});

app.delete('/api/cache/clear', async (req, res) => {
  try { res.json((await axios.delete(`${ML_API_URL}/cache/clear`)).data); }
  catch (e) { res.status(500).json({ error: 'Cache clear failed' }); }
});



app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => console.log(`Backend server running on port ${PORT}`));
