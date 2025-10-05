# BGP Sandbox - Project Management

## Architecture Overview

The BGP Sandbox consists of two types of containers:

### 1. **Main Services** (managed by docker-compose)
- `bgp-sandbox-api` - Backend API server
- `bgp-sandbox-frontend` - React frontend UI

### 2. **AS Instances** (dynamically created)
- `bgp-as65001`, `bgp-as65002`, etc. - Individual GoBGP instances
- Created automatically when the frontend loads
- Each AS runs its own GoBGP daemon with unique configuration
- Persist across docker-compose restarts (by design)

## Common Commands

### Using Make (Recommended)

```bash
# Start the project
make start

# Stop the project (keeps AS containers)
make stop

# Restart the project
make restart

# Remove everything (including AS containers)
make clean

# Remove only AS containers
make clean-as

# View logs
make logs

# Check status
make status

# Build images
make build
```

### Using Docker Compose Directly

```bash
# Start services
docker-compose up -d

# Stop services (AS containers persist)
docker-compose down

# View logs
docker-compose logs -f

# Rebuild and start
docker-compose up -d --build
```

### Managing AS Containers

```bash
# List AS containers
docker ps --filter "name=bgp-as"

# Remove all AS containers
./scripts/cleanup-as-containers.sh

# Remove a specific AS container
docker rm -f bgp-as65001
```

## Typical Workflows

### Clean Start
```bash
make clean    # Remove everything
make build    # Build images
make start    # Start services
```

### Development (Frontend/API changes)
```bash
# Frontend code is hot-reloaded automatically
# API changes require restart:
docker-compose restart api
```

### Complete Reset
```bash
make clean
make start
# Wait 10 seconds for AS containers to be created
# Refresh browser at http://localhost:3000
```

## Important Notes

⚠️ **AS containers persist across `docker-compose down`** - This is intentional! It allows:
- Faster restarts (no need to recreate containers)
- Preservation of state during development
- Independent lifecycle management

✅ **To fully clean up**, always run `make clean` instead of just `docker-compose down`

📌 **After a restart**, the frontend automatically reconnects to existing AS containers, so routing state is preserved at the GoBGP level, but you'll need to re-establish BGP peering through the UI.

## Troubleshooting

### "Container name already in use" errors
```bash
make clean-as
# Then reload the frontend
```

### AS containers not showing up
```bash
# Check if they're running
docker ps --filter "name=bgp-as"

# Check API logs
make logs-api
```

### Routes not appearing
1. Ensure AS containers are running: `docker ps --filter "name=bgp-as"`
2. Ensure API has reconnected: Check `http://localhost:8080/as/list`
3. Refresh the frontend: `Ctrl+R` in browser
4. Establish peering by clicking edges in the topology graph
5. Inject routes from the Config tab

## Port Usage

- **3000** - Frontend UI
- **8080** - Backend API
- **172.20.x.x** - AS container network (internal)
- Each AS listens on port 179 (BGP) on its container IP
