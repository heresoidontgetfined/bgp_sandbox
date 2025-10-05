# BGP Sandbox API Documentation

Base URL: `http://localhost:8080`

## Overview

The BGP Sandbox API provides RESTful and WebSocket endpoints for controlling and monitoring a BGP routing environment powered by GoBGP. This API allows you to manage BGP neighbors, inject/withdraw prefixes, apply routing policies, and monitor the routing table in real-time.

## WebSocket Connection

Connect to `ws://localhost:8080` for real-time updates about BGP events.

### Event Types

The WebSocket broadcasts JSON messages with the following types:

```json
{
  "type": "neighbor_enabled",
  "peer": "10.0.100.1"
}
```

```json
{
  "type": "neighbor_disabled",
  "peer": "10.0.100.1"
}
```

```json
{
  "type": "prefix_injected",
  "prefix": "192.168.1.0/24",
  "nexthop": "10.0.0.1"
}
```

```json
{
  "type": "prefix_withdrawn",
  "prefix": "192.168.1.0/24"
}
```

```json
{
  "type": "policy_applied",
  "policy_type": "local-pref",
  "value": 200,
  "neighbor": "AS100"
}
```

## REST Endpoints

### Health Check

**GET** `/health`

Check if the API is running.

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2025-10-03T20:00:00.000Z"
}
```

---

### Enable BGP Neighbor

**POST** `/neighbor/enable`

Enable a BGP peering session with a neighbor.

**Request Body:**
```json
{
  "peer_address": "10.0.100.1",
  "peer_as": 100,
  "local_as": 65001
}
```

**Parameters:**
- `peer_address` (string, required): IP address of the BGP peer
- `peer_as` (number, required): AS number of the peer
- `local_as` (number, required): Local AS number

**Response:**
```json
{
  "success": true,
  "peer": "10.0.100.1"
}
```

**Error Response:**
```json
{
  "error": "Error message description"
}
```

---

### Disable BGP Neighbor

**POST** `/neighbor/disable`

Tear down a BGP peering session.

**Request Body:**
```json
{
  "peer_address": "10.0.100.1"
}
```

**Parameters:**
- `peer_address` (string, required): IP address of the BGP peer to disable

**Response:**
```json
{
  "success": true,
  "peer": "10.0.100.1"
}
```

---

### List BGP Neighbors

**GET** `/neighbors`

Retrieve all configured BGP neighbors and their states.

**Response:**
```json
{
  "neighbors": [
    {
      "address": "10.0.100.1",
      "as": 100,
      "state": {
        "session_state": "ESTABLISHED",
        "admin_state": "UP"
      }
    }
  ]
}
```

---

### Inject Prefix

**POST** `/prefix/inject`

Inject a prefix into the BGP routing table.

**Request Body:**
```json
{
  "prefix": "192.168.1.0/24",
  "nexthop": "10.0.0.1",
  "as_path": [65001, 100]
}
```

**Parameters:**
- `prefix` (string, required): CIDR notation of the prefix (e.g., "192.168.1.0/24")
- `nexthop` (string, required): Next hop IP address
- `as_path` (array of numbers, optional): AS path for the prefix

**Response:**
```json
{
  "success": true,
  "prefix": "192.168.1.0/24"
}
```

---

### Withdraw Prefix

**POST** `/prefix/withdraw`

Withdraw a previously injected prefix from the BGP routing table.

**Request Body:**
```json
{
  "prefix": "192.168.1.0/24"
}
```

**Parameters:**
- `prefix` (string, required): CIDR notation of the prefix to withdraw

**Response:**
```json
{
  "success": true,
  "prefix": "192.168.1.0/24"
}
```

---

### Get Routes

**GET** `/routes`

Retrieve all routes from the BGP RIB (Routing Information Base).

**Response:**
```json
{
  "routes": [
    {
      "prefix": "192.168.1.0/24",
      "paths": [
        {
          "nexthop": "10.0.0.1",
          "as_path": {
            "segments": [
              {
                "type": 2,
                "numbers": [65001, 100]
              }
            ]
          },
          "local_pref": 100,
          "best": true
        }
      ]
    }
  ]
}
```

**Path Attributes:**
- `nexthop`: Next hop IP address
- `as_path`: AS path information
- `local_pref`: Local preference value
- `best`: Boolean indicating if this is the best path

---

### Apply BGP Policy

**POST** `/policy/apply`

Apply a BGP routing policy to influence path selection.

**Request Body:**
```json
{
  "policy_type": "local-pref",
  "value": 200,
  "neighbor": "AS100"
}
```

**Parameters:**
- `policy_type` (string, required): Type of policy to apply
  - `local-pref`: Set local preference
  - `as-path-prepend`: Prepend AS number to path
  - `med`: Set Multi-Exit Discriminator
  - `community`: Set BGP community
- `value` (any, required): Value for the policy (type depends on policy_type)
- `neighbor` (string, optional): Specific neighbor to apply policy to

**Response:**
```json
{
  "success": true,
  "policy_type": "local-pref",
  "value": 200
}
```

---

## Policy Types Explained

### Local Preference
Sets the local preference attribute for route selection. Higher values are preferred.

**Example:**
```json
{
  "policy_type": "local-pref",
  "value": 200
}
```

### AS Path Prepend
Prepends the specified AS number to the AS path, making the path less preferred.

**Example:**
```json
{
  "policy_type": "as-path-prepend",
  "value": 65001
}
```

### MED (Multi-Exit Discriminator)
Sets the MED value for routes. Lower MED values are preferred.

**Example:**
```json
{
  "policy_type": "med",
  "value": 50
}
```

### Community
Applies a BGP community to routes. Communities can be used for route filtering and policy application.

**Example:**
```json
{
  "policy_type": "community",
  "value": "65001:100"
}
```

---

## Error Handling

All endpoints return standard HTTP status codes:

- `200 OK`: Request successful
- `400 Bad Request`: Missing or invalid parameters
- `500 Internal Server Error`: Server-side error (GoBGP error, connection issues, etc.)

Error responses include a JSON object with an `error` field:

```json
{
  "error": "Description of what went wrong"
}
```

---

## Example Usage

### Using curl

Enable a BGP neighbor:
```bash
curl -X POST http://localhost:8080/neighbor/enable \
  -H "Content-Type: application/json" \
  -d '{
    "peer_address": "10.0.100.1",
    "peer_as": 100,
    "local_as": 65001
  }'
```

Inject a prefix:
```bash
curl -X POST http://localhost:8080/prefix/inject \
  -H "Content-Type: application/json" \
  -d '{
    "prefix": "192.168.1.0/24",
    "nexthop": "10.0.0.1",
    "as_path": [65001]
  }'
```

Get all routes:
```bash
curl http://localhost:8080/routes
```

### Using JavaScript/Fetch

```javascript
// Enable neighbor
await fetch('http://localhost:8080/neighbor/enable', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    peer_address: '10.0.100.1',
    peer_as: 100,
    local_as: 65001
  })
});

// Get routes
const response = await fetch('http://localhost:8080/routes');
const data = await response.json();
console.log(data.routes);
```

---

## Notes

- The API uses GoBGP's gRPC interface internally to control the BGP daemon
- All BGP operations are performed on the GoBGP instance running at `GOBGP_HOST` (default: `localhost:50051`)
- WebSocket connections are maintained for real-time updates
- The API supports IPv4 unicast routes (AFI 1, SAFI 1)
