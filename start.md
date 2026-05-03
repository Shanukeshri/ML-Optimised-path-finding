# 🚀 START.md — Every Command to Run Everything

---

## 1. Prerequisites

```bash
# Check versions
node --version       # need v18+
python3 --version    # need 3.11+
docker --version     # need 20+
docker compose version
```

---

## 2. Local Development (No Docker)

### 2a. ML API (FastAPI)
```bash
cd ml-api
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
# → Running at http://localhost:8000
```

### 2b. Backend (Express)
```bash
cd backend
npm install
node server.js
# → Running at http://localhost:5001
```

### 2c. Frontend (Vite)
```bash
cd frontend
npm install
npm run dev
# → Running at http://localhost:5173
```

### Open in browser
```
http://localhost:5173/route-finder
```

---

## 3. Docker Compose (All Services at Once)

```bash
# From project root
cp .env.example .env          # edit as needed

docker compose up --build -d

# Services:
# Frontend  → http://localhost:80
# Backend   → http://localhost:5001
# ML API    → http://localhost:8000
# Prometheus→ http://localhost:9090
# Grafana   → http://localhost:3000  (admin / admin123)
```

### Stop all
```bash
docker compose down
```

### View logs
```bash
docker compose logs -f backend
docker compose logs -f ml-api
```

### Rebuild a single service
```bash
docker compose up --build backend -d
```

---

## 4. Docker Swarm (Production)

### 4a. Build images first
```bash
docker build -t daa-frontend:latest ./frontend
docker build -t daa-backend:latest ./backend
docker build -t daa-ml-api:latest ./ml-api
```

### 4b. Init Swarm (first time only)
```bash
docker swarm init
```

### 4c. Deploy the stack
```bash
docker stack deploy -c docker-swarm.yml daa-stack
```

### 4d. Verify services are running
```bash
docker stack services daa-stack
docker stack ps daa-stack
```

### 4e. Scale a service
```bash
docker service scale daa-stack_backend=3
```

### 4f. Update a service (rolling update)
```bash
docker service update --image daa-backend:latest daa-stack_backend
```

### 4g. Remove the stack
```bash
docker stack rm daa-stack
```

### 4h. Leave the swarm
```bash
docker swarm leave --force
```

---

## 5. Monitoring

### Prometheus
```
http://localhost:9090
# Query example: http_request_duration_ms_bucket
```

### Grafana
```
http://localhost:3000
Username: admin
Password: admin123
```
Prometheus datasource is auto-provisioned. Create a dashboard and add panels using:
- `rate(http_request_duration_ms_count[1m])` — requests per second
- `route_requests_total` — total route requests by cache usage

---

## 6. Cache Management

```bash
# View cache stats
curl http://localhost:5001/api/cache/stats

# Clear cache
curl -X DELETE http://localhost:5001/api/cache/clear
```

---

## 7. GitHub Actions CI/CD

Set these secrets in your GitHub repo (`Settings → Secrets → Actions`):

| Secret | Value |
|---|---|
| `DOCKER_USERNAME` | Your Docker Hub username |
| `DOCKER_PASSWORD` | Your Docker Hub password / token |
| `SWARM_HOST` | IP of your Swarm manager node |
| `SWARM_USER` | SSH username (e.g. `ubuntu`) |
| `SWARM_SSH_KEY` | Contents of your private SSH key |

Push to `main` branch to trigger the full pipeline:
```bash
git add .
git commit -m "feat: deploy"
git push origin main
```

Pipeline stages: **Test → Build → Push → Deploy to Swarm**

---

## 8. Useful Health Checks

```bash
curl http://localhost:8000/health    # ML API
curl http://localhost:5001/health    # Backend
curl http://localhost:5001/metrics   # Prometheus metrics
```

---

## 9. Troubleshooting

| Problem | Fix |
|---|---|
| Port already in use | `lsof -ti:5001 \| xargs kill -9` |
| Overpass returns empty | Area too large or no roads — try closer locations |
| Grafana blank | Wait 30s for Prometheus to scrape first data |
| Swarm service not starting | `docker service logs daa-stack_backend` |
| ML model missing | `cd ml-api && python train_tsp_model.py` |
