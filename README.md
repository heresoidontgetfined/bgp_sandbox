# BGP Sandbox

An educational BGP sandbox application for learning and experimenting with Border Gateway Protocol. This interactive environment allows you to visualize BGP routing, manipulate routing policies, and observe how BGP path selection works in real-time using production-grade BGP implementations.

## Features

- 🖥️ **Interactive TUI**: Colorful terminal interface built with Bubble Tea for launching the sandbox with custom configurations
- 🌐 **Network Visualization**: Browser-based interactive graph showing AS-level topology using Cytoscape.js
- 🔄 **Real-time Updates**: WebSocket connection for live routing updates and BGP events
- 🎯 **Multiple BGP Modes**:
  - **eBGP**: All routers in different autonomous systems
  - **iBGP**: All routers in the same autonomous system
  - **Mixed**: Combination of iBGP and eBGP for realistic enterprise scenarios
  - **Where's My Route™ Mode**: Troubleshooting challenge with randomized policies
- 🎛️ **BGP Controls**:
  - Toggle BGP neighborships on/off with visual feedback
  - Inject and withdraw prefixes
  - Apply routing policies (local-pref, AS-path prepend, MED, community tags)
  - Delete policies individually
  - View best path selection and alternate paths
  - Click animated ketchup packets to view NLRI (Network Layer Reachability Information)
- 🐋 **Multi-Instance Architecture**: Each AS runs in its own Docker container with dedicated GoBGP daemon
- 📚 **Educational**: No mock data - uses real BGP implementation (GoBGP v3.37.0)
- 📖 **Built-in Help**: Comprehensive how-to guide accessible from the TUI

## Architecture

```
┌─────────────────────────────┐
│         TUI Launcher        │  (Go + Bubble Tea)
│  - Config BGP mode          │
│  - Set peer count (2-10)    │
│  - Enable mystery mode      │
│  - Launch browser           │
└─────────────────────────────┘
              │
              ↓ (Opens browser with URL params)
┌─────────────────────────────┐              ┌─────────────────────────────┐
│         Frontend            │◄─────────────►│         Backend API         │
│   (React + Vite + Cyto.js) │  WebSocket   │      (Node.js/Express)      │
│  - Topology visualization   │  & REST      │  - AS management            │
│  - Route display            │              │  - BGP policy engine        │
│  - Policy controls          │              │  - Docker orchestration     │
└─────────────────────────────┘              └─────────────────────────────┘
                                                         │
                                                         │ CLI commands
                                                         ↓
                                              ┌─────────────────────────┐
                                              │   Dynamic GoBGP         │
                                              │   Instances             │
                                              │                         │
                                              │  ┌─────────────────┐   │
                                              │  │  AS 65001       │   │
                                              │  │  (GoBGP daemon) │   │
                                              │  └─────────────────┘   │
                                              │                         │
                                              │  ┌─────────────────┐   │
                                              │  │  AS 65002       │   │
                                              │  │  (GoBGP daemon) │   │
                                              │  └─────────────────┘   │
                                              │                         │
                                              │         ...             │
                                              └─────────────────────────┘
```

### Components

1. **TUI (Terminal UI)**: Go application using Bubble Tea for configuration and launching
   - BGP ASCII art and packet header visualization
   - Checkbox-based mode selection (eBGP, iBGP, both)
   - Interactive help guide with '?' key
   - Mystery mode toggle for troubleshooting challenges

2. **Frontend**: React + Vite + Cytoscape.js for network visualization
   - Dynamic topology generation based on TUI parameters
   - Real-time BGP updates via WebSocket
   - Animated ketchup packet visualization for route advertisements
   - NLRI modal with full BGP attributes display
   - Policy management with delete capability

3. **Backend API**: Node.js/Express service exposing REST and WebSocket endpoints
   - Dynamic AS container lifecycle management
   - GoBGP configuration generation and management
   - BGP policy application and tracking
   - Route origin tracking for visualization

4. **GoBGP Instances**: Production-grade BGP implementation (v3.37.0)
   - Each AS runs in isolated Docker container
   - Individual GoBGP daemon per AS
   - Ephemeral containers - created on demand, cleaned on shutdown

## Requirements

### System Requirements

- **Operating System**: macOS, Linux, or Windows with WSL2
- **Memory**: Minimum 4GB RAM (8GB recommended for 8+ AS instances)
- **Disk Space**: ~2GB for Docker images

### Software Dependencies

#### Required
- **Docker** (v20.10+) and **Docker Compose** (v2.0+)
  - [Install Docker Desktop](https://www.docker.com/products/docker-desktop/) (includes Compose)
  - Verify: `docker --version && docker-compose --version`

- **Go** (v1.21+)
  - [Install Go](https://go.dev/doc/install)
  - Verify: `go version`

- **Node.js** (v18+) and **npm** (v9+)
  - [Install Node.js](https://nodejs.org/) (includes npm)
  - Verify: `node --version && npm --version`

#### Optional (for manual setup)
- **GoBGP CLI tools** (v3.37.0)
  - Installed via: `go install github.com/osrg/gobgp/v3/cmd/gobgp@v3.37.0`

### Network Requirements

The following ports must be available:
- **3000**: Frontend dev server
- **8080**: Backend API server
- **172.20.0.0/16**: Docker network subnet for BGP containers

## Quick Start

### 1. Clone the Repository

```bash
git clone <repository-url>
cd bgp
```

### 2. Build Docker Images

```bash
make build
```

This builds:
- API container image
- Frontend container image
- GoBGP instance template image

### 3. Start Core Services

```bash
make start
```

This starts:
- API service on port 8080
- Frontend dev server on port 3000

**Note**: AS containers are NOT started yet - they're created dynamically by the TUI.

### 4. Launch the TUI

```bash
# Ensure Go is in your PATH
export PATH="/usr/local/go/bin:$PATH"

# Run the TUI
go run cmd/tui/main.go
```

### 5. Configure Your BGP Sandbox

Use the TUI to configure:
- **Peer Count** (2-10): Number of BGP routers
- **BGP Mode**:
  - `[✓] eBGP`: All routers in different AS (external BGP)
  - `[✓] iBGP`: All routers in same AS (internal BGP)
  - `[✓] Both`: Mixed mode - half routers share one AS, half share another
- **Mystery Mode**: Launches with randomized policies for troubleshooting practice
- **Advanced Options**: Graceful restart, multipath

Press `Enter` to launch the browser, or `?` for help.

### 6. Use the Web Interface

The TUI will automatically open your browser to `http://localhost:3000` with your configuration. You can:

**Topology Management:**
- Click nodes to select an AS
- Click edges to enable/disable BGP sessions (green = enabled, gray = disabled)
- Watch animated ketchup packets flow when routes are advertised

**Route Operations:**
- Inject prefixes with optional communities
- View routing table with BGP attributes (AS path, next hop, local pref, MED, communities)
- Click ketchup packets to view NLRI details

**Policy Management:**
- Apply import/export policies (local-pref, AS-path prepend, MED, community)
- View active policies on selected AS
- Delete policies with the ✕ button

### 7. Stop the Sandbox

```bash
make stop
```

This will:
- Stop docker-compose services (API + Frontend)
- Remove all dynamically created AS containers
- Clean up the environment

## Project Structure

```
bgp/
├── cmd/
│   └── tui/
│       └── main.go                 # TUI launcher application
├── backend/
│   └── api/
│       ├── server.js               # Express server with Docker/GoBGP integration
│       └── package.json
├── frontend/
│   ├── src/
│   │   ├── App.jsx                # Main React component
│   │   └── App.css                # Styles (includes ketchup packet CSS)
│   ├── package.json
│   └── vite.config.js
├── docker/
│   ├── Dockerfile.api             # API container
│   ├── Dockerfile.frontend        # Frontend container
│   └── Dockerfile.gobgp-instance  # GoBGP AS instance template
├── scripts/
│   └── cleanup-as-containers.sh   # Remove AS containers
├── docker-compose.yml             # Core services (API + Frontend only)
├── Makefile                       # Build and lifecycle commands
└── README.md
```

## Makefile Commands

```bash
make help       # Show available commands
make build      # Build all Docker images
make start      # Start API and Frontend services
make stop       # Stop services and clean up ALL AS containers
make restart    # Restart docker-compose services
make clean      # Full cleanup (same as stop)
make clean-as   # Remove only AS containers (keep main services running)
make logs       # Show logs from all services
make logs-api   # Show API logs only
make logs-frontend  # Show frontend logs only
make status     # Show status of all containers
```

## Usage Examples

### Inject a Prefix with Communities

1. Click on an AS node in the graph
2. Navigate to "Config" tab
3. Enter prefix: `192.168.1.0/24`
4. Enter next hop: `10.0.1.1`
5. Enter communities: `65001:100, 65001:200`
6. Click "Inject Prefix"

### Apply AS Path Prepend Policy

1. Select an AS node
2. Go to "Config" tab
3. Choose "AS Path Prepend" from policy dropdown
4. Select direction: Import or Export
5. Enter prepend count (e.g., `3`)
6. Click "Apply Policy"

### View NLRI Details

1. Enable a BGP session by clicking an edge
2. Inject a route from one of the connected AS
3. Watch the animated ketchup packet appear on the edge
4. Click the ketchup packet to see full NLRI details including:
   - Prefix and next hop
   - AS path
   - Communities
   - Local preference
   - MED (Multi-Exit Discriminator)

### Delete a Policy

1. Select an AS that has active policies
2. View "Active Policies" section
3. Click the red ✕ button on the policy to delete
4. The container restarts automatically with updated configuration

### Mystery Mode (Troubleshooting Challenge)

1. Launch TUI with Mystery Mode enabled: `[✓] Where's My Route™ Mode`
2. A random route is injected at one AS with random policies applied
3. Your goal: Figure out which policies are affecting route propagation
4. Use route tables and NLRI inspection to identify the issue

## Configuration

### BGP Mode Behavior

- **eBGP Mode**: Each router gets unique AS number (65001, 65002, 65003, ...)
- **iBGP Mode**: All routers share same AS number (65001)
- **Mixed Mode**:
  - With 4 routers: AS 65001 (2 routers), AS 65002 (2 routers)
  - Creates iBGP within each AS, eBGP between AS groups

### Frontend API URL

The frontend connects to the API at `http://localhost:8080` by default. To change this, set the `VITE_API_URL` environment variable:

```bash
export VITE_API_URL=http://custom-host:8080
```

## Troubleshooting

### Docker containers won't start

```bash
# Check logs
make logs

# Check specific service
make logs-api
make logs-frontend

# Verify Docker is running
docker ps
```

### Port already in use

```bash
# Find process using port 8080 or 3000
lsof -i :8080
lsof -i :3000

# Kill the process or change ports in docker-compose.yml
```

### AS containers not created

1. Verify API is running: `curl http://localhost:8080/health`
2. Check API logs: `make logs-api`
3. Verify Docker socket is accessible: `ls -la /var/run/docker.sock`

### Frontend can't connect to API

1. Verify API is running: `curl http://localhost:8080/health`
2. Check browser console for CORS errors
3. Ensure WebSocket connection succeeds (check Network tab)

### Old AS containers still running

```bash
# Clean up all AS containers
make clean-as

# Or manually
docker ps --filter "name=bgp-as" -q | xargs docker rm -f
```

### Go command not found

```bash
# Add Go to PATH
export PATH="/usr/local/go/bin:$PATH"

# Or add to your shell profile
echo 'export PATH="/usr/local/go/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

### Routes not appearing in table

1. Verify BGP session is enabled (edge should be green)
2. Check that route was injected successfully (check API logs)
3. Ensure AS has neighbors: Click node → "Neighbors" tab
4. View NLRI by clicking ketchup packets to see route advertisements

## Development

### Hot Reload

Both frontend and backend support hot reload in development mode:

```bash
# Frontend (Vite) - auto-reload on file changes
cd frontend && npm run dev

# Backend (with nodemon) - auto-reload on file changes
cd backend/api && npm run dev
```

### Debugging BGP Issues

```bash
# Check GoBGP configuration for an AS
docker exec bgp-as65001 cat /etc/gobgp/gobgpd.conf

# View GoBGP logs
docker logs bgp-as65001

# Execute GoBGP CLI commands
docker exec bgp-as65001 gobgp global rib
docker exec bgp-as65001 gobgp neighbor
```

### Adding New Policy Types

1. Update backend policy application logic in `backend/api/server.js`
2. Add policy generation in `generateGoBGPConfig()` function
3. Update frontend policy dropdown in `frontend/src/App.jsx`
4. Add policy documentation to help guide in TUI

## Learning Resources

### BGP Fundamentals
- [GoBGP Documentation](https://github.com/osrg/gobgp)
- [BGP Best Path Selection Algorithm](https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html)
- [Understanding BGP Attributes](https://www.networkacademy.io/ccna/bgp/bgp-attributes)

### Route Policies
- [BGP Communities](https://www.rfc-editor.org/rfc/rfc1997)
- [AS Path Prepending](https://www.noction.com/blog/bgp-as-path-prepending)
- [Local Preference vs MED](https://community.cisco.com/t5/networking-knowledge-base/understanding-local-preference-and-med-in-bgp/ta-p/3115929)

### Technical Deep Dives
- [iBGP vs eBGP](https://www.networkacademy.io/ccnp-enterprise/bgp/ibgp-vs-ebgp)
- [BGP Route Reflectors](https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/217987-understand-bgp-route-reflector.html)
- [NLRI and BGP UPDATE Messages](https://www.rfc-editor.org/rfc/rfc4271#section-3.1)

## License

MIT

## Contributing

Contributions welcome! This is an educational project designed to help people learn BGP. Please ensure:
- Code is well-documented
- New features include examples in README
- Changes maintain educational value

## Acknowledgments

- [GoBGP](https://github.com/osrg/gobgp) - Production BGP implementation (v3.37.0)
- [Bubble Tea](https://github.com/charmbracelet/bubbletea) - Elegant TUI framework
- [Cytoscape.js](https://js.cytoscape.org/) - Graph visualization library
- [Lipgloss](https://github.com/charmbracelet/lipgloss) - TUI styling
