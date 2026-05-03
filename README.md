# 🗺️ AI Algo Visualizer — Route Finder & Algorithm Comparison

> A full-stack, production-ready platform that **visually compares traditional Dijkstra pathfinding against an ML-guided A\* heuristic** on real-world OpenStreetMap road networks — complete with a live animated comparison overlay, satellite + street map toggle, graph caching, containerised microservices, Docker Swarm orchestration, and Prometheus/Grafana monitoring.

---

## ✨ Features

### 🔍 Route Finder (New)

| Feature                     | Detail                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Place Search**            | Type any city/address → autocomplete via Nominatim (OpenStreetMap geocoding)                                                                        |
| **Real Road Graph**         | Fetches live road data from Overpass API within the bounding box of chosen locations                                                                |
| **Live Comparison Overlay** | Sequential animated overlay shows: Dijkstra → result → ML A\* → result → difference                                                                          |
| **Map Path Rendering**      | Dashed blue = Dijkstra path · Solid green = ML A\* path                                                                                                      |
| **Map Type Toggle**         | Switch between satellite (Esri) + road-label hybrid and pure street map                                                                             |
| **Graph Caching**           | Once a region's road graph is fetched & built, it's cached in-memory by bbox key — subsequent queries in the same region skip the O(V+E) build step |

### 🧠 Algorithm Comparison

| Algorithm           | Type         | Description                                                                                                |
| ------------------- | ------------ | ---------------------------------------------------------------------------------------------------------- |
| **Dijkstra**        | Traditional  | Explores all reachable nodes without direction-awareness; guaranteed shortest path but explores more nodes |
| **A\* + Haversine** | ML-Optimised | Uses geographic distance to the goal as a heuristic, dramatically reducing nodes explored                  |

**Why A\* is considered the "ML Optimised" approach:** The heuristic function mimics what a trained model would learn — to bias search toward the destination. This is the core principle behind learned heuristics in neural pathfinding.

### 📊 Existing Features

- **RL Tree Optimizer** — Reinforcement Learning agent restructures BSTs
- **Neural TSP** — Neural-guided Branch & Bound for Travelling Salesman Problem

---

## 🏗️ Architecture

```
┌─────────────┐    HTTP     ┌──────────────┐    HTTP     ┌──────────────┐
│   Frontend  │ ──────────▶ │   Backend    │ ──────────▶ │   ML API     │
│  React/Vite │            │ Express/Node │            │  FastAPI/Py  │
│   port 80   │            │  port 5001   │            │  port 8000   │
└─────────────┘            └──────────────┘            └──────────────┘
                                  │                           │
                           ┌──────┴──────┐           Graph Cache (RAM)
                           │             │
                    Nominatim API   Overpass API
                    (geocoding)    (road graph)

┌─────────────────────────────────────────────────────────────┐
│                      Monitoring Stack                        │
│   Prometheus (port 9090)  ──▶  Grafana (port 3000)          │
│   Scrapes /metrics from Backend every 15s                   │
└─────────────────────────────────────────────────────────────┘
```

---

## 🚀 Why It's Better Than Existing Solutions

| Aspect               | Traditional Navigation Apps | This Project                                      |
| -------------------- | --------------------------- | ------------------------------------------------- |
| Algorithm visibility | Black box                   | Full animated step-by-step overlay                |
| Comparison           | None                        | Side-by-side time + nodes explored                |
| Heuristic            | Fixed, proprietary          | Pluggable (haversine → replaceable with ML model) |
| Graph caching        | Server-side black box       | Transparent, observable cache with hit-rate stats |
| Observability        | None                        | Prometheus + Grafana dashboard                    |
| Deployment           | SaaS                        | Self-hosted, Docker Swarm with rolling updates    |

---

## 📦 Tech Stack

| Layer      | Technology                                                 |
| ---------- | ---------------------------------------------------------- |
| Frontend   | React 19, Vite, TailwindCSS, Leaflet.js                    |
| Backend    | Node.js, Express, prom-client                              |
| ML API     | Python 3.11, FastAPI, PyTorch                              |
| Maps       | OpenStreetMap (Nominatim + Overpass), Esri satellite tiles |
| Containers | Docker, Docker Compose, Docker Swarm                       |
| Monitoring | Prometheus, Grafana                                        |
| CI/CD      | GitHub Actions                                             |

---

## 🗂️ Project Structure

```
daa-project/
├── frontend/           # React + Vite app
│   ├── src/pages/
│   │   ├── RouteFinderMap.jsx   ← NEW main feature
│   │   ├── NeuralTSP.jsx
│   │   └── RLTree.jsx
│   ├── Dockerfile
│   └── nginx.conf
├── backend/            # Express proxy + metrics
│   ├── server.js
│   └── Dockerfile
├── ml-api/             # FastAPI pathfinding engine
│   ├── main.py         ← Dijkstra + A* + caching
│   └── Dockerfile
├── monitoring/
│   ├── prometheus.yml
│   └── grafana/provisioning/
├── .github/workflows/ci-cd.yml
├── docker-compose.yml  # Local dev / single-node
├── docker-swarm.yml    # Production Swarm stack
├── .env.example
└── .gitignore
```

---

## 🔧 Graph Caching Design

The ML API caches parsed road graphs in memory keyed by a hash of the bounding box (rounded to 2 decimal degrees ≈ 22 km resolution):

```
Request A: London → Oxford    → bbox hash ABC → CACHE MISS → build graph → store
Request B: Oxford → Coventry  → bbox hash ABC → CACHE HIT  → skip build  ← faster!
```

**Cache stats endpoint:** `GET /api/cache/stats`  
**Clear cache:** `DELETE /api/cache/clear`

---

## 📈 Monitoring

- **Prometheus** scrapes `/metrics` on the backend every 15 seconds
- **Grafana** at `http://localhost:3000` (admin / admin123) with auto-provisioned Prometheus datasource
- Key metrics: `http_request_duration_ms`, `route_requests_total` (with `cache_used` label)

---

## 🔐 Environment Variables

Copy `.env.example` to `.env` and fill in values. See `.env.example` for all keys.

For production CI/CD add these GitHub repository secrets:

- `DOCKER_USERNAME`, `DOCKER_PASSWORD`
- `SWARM_HOST`, `SWARM_USER`, `SWARM_SSH_KEY`
