# BGP Sandbox - Project Management

## Architecture Overview

The BGP Sandbox uses a multi-tier containerized architecture with dynamic AS instance creation:

### 1. **Core Services** (managed by docker-compose)
- `bgp-sandbox-api` - Node.js/Express backend API server (port 8080)
- `bgp-sandbox-frontend` - React/Vite frontend UI (port 3000)

### 2. **AS Instances** (dynamically created by API)
- `bgp-as65001`, `bgp-as65002`, etc. - Individual GoBGP daemon containers
- Created on-demand when TUI launches the frontend with specific configuration
- Each AS runs isolated GoBGP instance with unique configuration
- **Ephemeral lifecycle**: Created dynamically, cleaned up on shutdown
- Unique AS numbers determined by BGP mode (eBGP, iBGP, or mixed)

### 3. **TUI Launcher** (standalone Go application)
- Terminal UI for configuring sandbox parameters
- Launches browser with URL parameters (peer count, BGP type, mystery mode)
- Does not run as a persistent service

## Workflow

```
1. make start          → Starts API + Frontend (NO AS containers yet)
2. go run cmd/tui/main.go  → Configure and launch browser
3. Frontend loads      → API creates AS containers based on URL params
4. Use web interface   → Interact with BGP sandbox
5. make stop           → Stops services + removes ALL AS containers
```

## Common Commands

### Using Make (Recommended)

```bash
# Build all Docker images (API, Frontend, GoBGP template)
make build

# Start core services (API + Frontend only)
make start

# Stop services AND clean up all AS containers
make stop

# Restart docker-compose services (keeps AS containers running)
make restart

# Full cleanup (same as stop)
make clean

# Remove ONLY AS containers (keep API/Frontend running)
make clean-as

# View logs from all services
make logs

# View specific service logs
make logs-api
make logs-frontend

# Check status of all containers
make status
```

### Using Docker Compose Directly

```bash
# Start services
docker-compose up -d

# Stop services (AS containers must be cleaned separately)
docker-compose down

# View logs
docker-compose logs -f

# Rebuild and start
docker-compose up -d --build
```

### Managing AS Containers

```bash
# List all AS containers
docker ps --filter "name=bgp-as"

# Remove all AS containers (automated script)
./scripts/cleanup-as-containers.sh

# Remove a specific AS container
docker rm -f bgp-as65001

# View AS container logs
docker logs bgp-as65001

# Execute GoBGP commands in AS container
docker exec bgp-as65001 gobgp global rib
docker exec bgp-as65001 gobgp neighbor

# View GoBGP configuration
docker exec bgp-as65001 cat /etc/gobgp/gobgpd.conf
```

## Typical Workflows

### First Time Setup
```bash
# 1. Clone repository
git clone <repo-url> && cd bgp

# 2. Build all images
make build

# 3. Start core services
make start

# 4. Launch TUI
go run cmd/tui/main.go

# 5. Configure in TUI and press Enter to launch browser
# 6. AS containers are created automatically
# 7. Use web interface to configure BGP
```

### Daily Development

#### Frontend Changes (hot-reload enabled)
```bash
# Changes auto-reload - no restart needed
# Just edit files in frontend/src/
```

#### Backend Changes
```bash
# Restart API after code changes
docker-compose restart api

# Or use nodemon for auto-reload (if configured)
cd backend/api && npm run dev
```

#### Testing Different BGP Configurations
```bash
# 1. Clean up previous AS containers
make clean-as

# 2. Rerun TUI with new configuration
go run cmd/tui/main.go

# 3. Frontend will create new AS containers with new config
```

### Complete Reset
```bash
# Stop everything and clean up
make stop

# Rebuild images (if code changed)
make build

# Start fresh
make start

# Launch TUI with desired configuration
go run cmd/tui/main.go
```

### Debugging BGP Issues
```bash
# 1. Check AS containers are running
make status

# 2. View API logs for container creation
make logs-api

# 3. Check specific AS container logs
docker logs bgp-as65001

# 4. Inspect GoBGP state
docker exec bgp-as65001 gobgp global rib
docker exec bgp-as65001 gobgp neighbor

# 5. View BGP configuration
docker exec bgp-as65001 cat /etc/gobgp/gobgpd.conf
```

## Important Notes

### AS Container Lifecycle
✅ **AS containers are ephemeral and dynamically created:**
- Created when frontend initializes based on TUI parameters
- Each configuration in TUI creates unique set of AS containers
- Cleaned up automatically by `make stop` or `make clean`
- NOT managed by docker-compose (only API/Frontend are)

⚠️ **Important:** After running `docker-compose down`, AS containers remain running. Always use `make stop` for complete cleanup.

### BGP Mode Behavior
- **eBGP mode**: Each router gets unique AS (65001, 65002, 65003, ...)
- **iBGP mode**: All routers share same AS (65001)
- **Mixed mode**: Routers split into 2 AS groups (e.g., 2 in AS 65001, 2 in AS 65002)

### State Preservation
📌 **BGP state is NOT preserved across restarts:**
- AS containers are recreated each time
- Routing tables start empty
- BGP sessions must be re-established
- Policies must be reapplied

### TUI Parameters
The TUI generates URL parameters that control frontend behavior:
```
http://localhost:3000?peers=4&type=mixed&graceful=false&multipath=true&mystery=false
```
- `peers`: Number of BGP routers (2-10)
- `type`: BGP mode (eBGP, iBGP, mixed)
- `graceful`: Enable graceful restart
- `multipath`: Enable multipath BGP
- `mystery`: Where's My Route™ Mode (randomized policies)

## Troubleshooting

### AS Containers Not Created
```bash
# Check API is running
curl http://localhost:8080/health

# Check API logs for errors
make logs-api

# Verify Docker socket is accessible
ls -la /var/run/docker.sock

# Manually trigger AS creation
curl -X POST http://localhost:8080/as/create \
  -H "Content-Type: application/json" \
  -d '{"as_number": 65001}'
```

### "Container name already in use" Errors
```bash
# Clean up old AS containers
make clean-as

# Or manually
docker ps -a --filter "name=bgp-as" -q | xargs docker rm -f

# Then reload the frontend
```

### AS Containers Not Showing in Status
```bash
# List all containers (including stopped)
docker ps -a --filter "name=bgp-as"

# Check if they're running but not in docker-compose
docker ps --filter "name=bgp-as"

# API manages these containers outside docker-compose
```

### Routes Not Appearing
1. **Verify AS containers exist:** `docker ps --filter "name=bgp-as"`
2. **Check BGP session is enabled:** Edge should be green in UI
3. **Verify route injection succeeded:** Check API logs
4. **Ensure AS has neighbors:** Click node → "Neighbors" tab
5. **View NLRI details:** Click ketchup packet on edge
6. **Check policies:** Some policies may filter routes

### Frontend Can't Connect to API
```bash
# Verify API is running
curl http://localhost:8080/health

# Check API is accessible from browser
curl http://localhost:8080/as/list

# Check WebSocket connection in browser console
# Should see: "WebSocket connected"

# Verify CORS settings in backend/api/server.js
```

### Policy Not Applied
```bash
# Check policy was saved
curl http://localhost:8080/policies?as=65001

# View GoBGP config to verify policy syntax
docker exec bgp-as65001 cat /etc/gobgp/gobgpd.conf

# Check container restarted after policy application
docker ps --filter "name=bgp-as65001" --format "{{.Status}}"

# View GoBGP logs for errors
docker logs bgp-as65001
```

### Mixed Mode Not Showing iBGP
```bash
# Verify AS numbers are duplicated (expected for iBGP)
# For 4 routers in mixed mode, should see:
#   - 2 routers in AS 65001
#   - 2 routers in AS 65002

# Check frontend URL parameters
# Should have: ?type=mixed

# Verify unique AS containers created
docker ps --filter "name=bgp-as" --format "{{.Names}}"
# Should see: bgp-as65001, bgp-as65002 (not 4 separate containers)
```

## Port Usage

### External Ports
- **3000** - Frontend UI (Vite dev server)
- **8080** - Backend API (Express server)

### Internal Ports (Docker network)
- **172.20.0.0/16** - AS container network subnet
- Each AS container listens on port 179 (BGP) on its internal IP
- GoBGP gRPC API on port 50051 (internal to container)

### Port Conflicts
```bash
# Check if ports are in use
lsof -i :3000
lsof -i :8080

# Kill process using port
kill -9 <PID>

# Or change ports in docker-compose.yml
```

## Development Tips

### Hot Reload Setup
```bash
# Frontend (Vite) - already configured
cd frontend
npm run dev  # Auto-reload on file changes

# Backend (requires nodemon)
cd backend/api
npm install -D nodemon
npm run dev  # Auto-reload on file changes
```

### Debugging Container Creation
```bash
# Watch API logs while creating AS
make logs-api &

# Trigger AS creation
curl -X POST http://localhost:8080/as/create \
  -H "Content-Type: application/json" \
  -d '{"as_number": 65001}'

# Check container was created
docker ps --filter "name=bgp-as65001"
```

### Testing Policy Changes
```bash
# 1. Apply policy through UI
# 2. Check policy was saved
curl http://localhost:8080/policies?as=65001

# 3. Verify config was regenerated
docker exec bgp-as65001 cat /etc/gobgp/gobgpd.conf | grep -A 10 "policy-definitions"

# 4. Check container restarted
docker logs bgp-as65001 | tail -20
```

### Viewing BGP State
```bash
# View routing table
docker exec bgp-as65001 gobgp global rib

# View neighbors
docker exec bgp-as65001 gobgp neighbor

# View specific neighbor
docker exec bgp-as65001 gobgp neighbor 172.20.0.3

# View JSON output
docker exec bgp-as65001 gobgp global rib -j | jq
```

## Performance Considerations

### Resource Usage Per AS Container
- **Memory**: ~50-100MB per AS instance
- **CPU**: Minimal (idle: <1%, active: 2-5%)
- **Disk**: ~200MB for GoBGP image (shared across containers)

### Recommended Limits
- **2-4 AS**: Runs on any modern machine
- **5-8 AS**: Recommended 8GB RAM
- **9-10 AS**: Recommended 16GB RAM, may see slower route convergence

### Scaling Tips
- Use `make clean-as` between tests to free resources
- Monitor Docker stats: `docker stats --filter "name=bgp-as"`
- Reduce peer count if experiencing slowdowns
- Consider reducing auto-refresh interval in frontend (currently 5s)
