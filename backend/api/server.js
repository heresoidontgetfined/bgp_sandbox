const express = require('express');
const cors = require('cors');
const WebSocket = require('ws');
const { exec } = require('child_process');
const util = require('util');
const fs = require('fs').promises;

const execPromise = util.promisify(exec);

const app = express();
const PORT = process.env.PORT || 8080;

// In-memory store for AS instances
// Structure: Map<AS_number, { container_name, router_id, config_path, peers: Set }>
const asInstances = new Map();

// In-memory store for BGP policies per AS
// Structure: Map<AS_number, Array<{type, value, prefix, direction, neighbor}>>
const bgpPolicies = new Map();

// Track which routes were originated by which AS (for display purposes)
const routeOrigins = new Map(); // key: prefix, value: source_as

// Middleware
app.use(cors());
app.use(express.json());

// Helper function to execute docker commands
async function execDocker(command) {
  try {
    const { stdout, stderr } = await execPromise(command);
    if (stderr && !stderr.includes('Network not in table')) {
      console.error('Docker stderr:', stderr);
    }
    return stdout;
  } catch (error) {
    throw error;
  }
}

// Helper function to execute gobgp CLI commands on a specific AS instance
async function execGoBGP(asNumber, command) {
  const instance = asInstances.get(asNumber);
  if (!instance) {
    throw new Error(`AS${asNumber} instance not found`);
  }

  try {
    const { stdout, stderr } = await execPromise(
      `docker exec ${instance.container_name} gobgp ${command}`
    );
    if (stderr && !stderr.includes('Network not in table')) {
      console.error('GoBGP stderr:', stderr);
    }
    return stdout;
  } catch (error) {
    // Ignore "not in table" errors
    if (error.message && error.message.includes('Network not in table')) {
      return '';
    }
    throw error;
  }
}

// Generate GoBGP config for an AS
function generateGoBGPConfig(asNumber, routerId, containerIP) {
  return `[global.config]
  as = ${asNumber}
  router-id = "${routerId}"
  port = 179
  local-address-list = ["${containerIP}"]

[global.apply-policy.config]
  default-import-policy = "accept-route"
  default-export-policy = "accept-route"
`;
}

// Update GoBGP config file with neighbors and policies
async function updateGoBGPConfig(asNumber) {
  const instance = asInstances.get(asNumber);
  if (!instance) return;

  let config = `[global.config]
  as = ${asNumber}
  router-id = "${instance.router_id}"
  port = 179
  local-address-list = ["${instance.container_ip}"]

`;

  // Add policy definitions if any exist
  const policies = bgpPolicies.get(asNumber) || [];
  const exportPolicies = policies.filter(p => p.direction === 'export');
  const importPolicies = policies.filter(p => p.direction === 'import');

  if (exportPolicies.length > 0 || importPolicies.length > 0) {
    // Create policy definitions
    let policyNames = [];

    exportPolicies.forEach((policy, idx) => {
      const policyName = `export-policy-${idx}`;
      policyNames.push(policyName);

      config += `[[policy-definitions]]
  name = "${policyName}"
  [[policy-definitions.statements]]
    name = "stmt-${idx}"
`;

      if (policy.type === 'as-path-prepend') {
        config += `    [policy-definitions.statements.actions.bgp-actions.set-as-path-prepend]
      as = "last-as"
      repeat-n = ${policy.value || 1}
`;
      } else if (policy.type === 'local-pref') {
        config += `    [policy-definitions.statements.actions.bgp-actions]
      set-local-pref = ${policy.value}
`;
      } else if (policy.type === 'med') {
        config += `    [policy-definitions.statements.actions.bgp-actions]
      set-med = "${policy.value}"
`;
      }

      config += `    [policy-definitions.statements.actions]
      route-disposition = "accept-route"

`;
    });

    importPolicies.forEach((policy, idx) => {
      const policyName = `import-policy-${idx}`;
      policyNames.push(policyName);

      config += `[[policy-definitions]]
  name = "${policyName}"
  [[policy-definitions.statements]]
    name = "stmt-import-${idx}"
`;

      if (policy.type === 'as-path-prepend') {
        config += `    [policy-definitions.statements.actions.bgp-actions.set-as-path-prepend]
      as = "last-as"
      repeat-n = ${policy.value || 1}
`;
      } else if (policy.type === 'local-pref') {
        config += `    [policy-definitions.statements.actions.bgp-actions]
      set-local-pref = ${policy.value}
`;
      }

      config += `    [policy-definitions.statements.actions]
      route-disposition = "accept-route"

`;
    });
  }

  // Global apply-policy config
  config += `[global.apply-policy.config]
`;

  if (exportPolicies.length > 0) {
    const exportPolicyNames = exportPolicies.map((_, idx) => `"export-policy-${idx}"`).join(', ');
    config += `  export-policy-list = [${exportPolicyNames}]
`;
  }

  if (importPolicies.length > 0) {
    const importPolicyNames = importPolicies.map((_, idx) => `"import-policy-${idx}"`).join(', ');
    config += `  import-policy-list = [${importPolicyNames}]
`;
  }

  config += `  default-import-policy = "accept-route"
  default-export-policy = "accept-route"

`;

  // Add configured neighbors
  instance.peers.forEach(peerAS => {
    const peerInstance = asInstances.get(peerAS);
    if (peerInstance) {
      config += `[[neighbors]]
  [neighbors.config]
    neighbor-address = "${peerInstance.container_ip}"
    peer-as = ${peerAS}
  [neighbors.transport.config]
    local-address = "${instance.container_ip}"
    remote-port = 179

`;
    }
  });

  // Write config to temp file
  await fs.writeFile(instance.config_path, config);

  // Copy updated config into container
  await execDocker(`docker cp ${instance.config_path} ${instance.container_name}:/etc/gobgp/gobgpd.conf`);

  // Restart container to apply new config
  await execDocker(`docker restart ${instance.container_name}`);

  // Wait for daemon to start
  await new Promise(resolve => setTimeout(resolve, 2000));
}

// WebSocket server for real-time updates
const wss = new WebSocket.Server({ noServer: true });

wss.on('connection', (ws) => {
  console.log('Client connected via WebSocket');

  ws.on('message', (message) => {
    console.log('Received:', message);
  });

  ws.on('close', () => {
    console.log('Client disconnected');
  });
});

// Broadcast to all connected clients
function broadcast(data) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(data));
    }
  });
}

// Discover and reconnect to existing AS containers on startup
async function discoverExistingContainers() {
  console.log('Discovering existing AS containers...');
  try {
    const { stdout } = await execPromise('docker ps --filter "name=bgp-as" --format "{{.Names}}"');
    const containerNames = stdout.trim().split('\n').filter(name => name);

    for (const containerName of containerNames) {
      // Extract AS number from container name (bgp-as65001 -> 65001)
      const match = containerName.match(/bgp-as(\d+)/);
      if (!match) continue;

      const asNumber = parseInt(match[1]);
      const routerId = `10.${Math.floor(asNumber / 256)}.${asNumber % 256}.1`;
      const containerIP = `172.20.${Math.floor(asNumber / 256)}.${asNumber % 256}`;
      const configPath = `/tmp/gobgp-as${asNumber}.conf`;

      // Register the instance first (needed for execGoBGP to work)
      const peers = new Set();
      asInstances.set(asNumber, {
        container_name: containerName,
        router_id: routerId,
        container_ip: containerIP,
        config_path: configPath,
        peers: peers
      });

      // Query actual BGP neighbors from the container
      try {
        const neighborOutput = await execGoBGP(asNumber, 'neighbor -j');
        const neighbors = JSON.parse(neighborOutput);
        for (const neighbor of neighbors) {
          // Extract peer AS from neighbor data (try both conf and state)
          const peerAS = neighbor.conf?.peer_asn || neighbor.state?.peer_asn;
          if (peerAS) {
            peers.add(peerAS);
          }
        }
      } catch (e) {
        console.log(`Could not query neighbors for AS${asNumber}:`, e.message);
      }

      console.log(`Discovered AS${asNumber}: ${containerName}, peers: ${Array.from(peers).join(', ') || 'none'}`);
    }

    console.log(`Discovered ${asInstances.size} existing AS containers`);
  } catch (error) {
    console.error('Error discovering containers:', error.message);
  }
}

/**
 * POST /as/create
 * Create a new AS instance with its own GoBGP container
 */
app.post('/as/create', async (req, res) => {
  const { as_number } = req.body;

  if (!as_number) {
    return res.status(400).json({ error: 'Missing as_number' });
  }

  try {
    const asNumber = parseInt(as_number);

    if (asInstances.has(asNumber)) {
      return res.json({ success: true, message: 'AS already exists', as: asNumber });
    }

    const containerName = `bgp-as${asNumber}`;
    const routerId = `10.${Math.floor(asNumber / 256)}.${asNumber % 256}.1`;
    const containerIP = `172.20.${Math.floor(asNumber / 256)}.${asNumber % 256}`;
    const configPath = `/tmp/gobgp-as${asNumber}.conf`;

    // Check if container already exists
    let containerExists = false;
    try {
      await execDocker(`docker inspect ${containerName}`);
      containerExists = true;
      console.log(`Container ${containerName} already exists, reconnecting...`);
    } catch (e) {
      // Container doesn't exist, will create it
    }

    // Generate initial config
    const config = generateGoBGPConfig(asNumber, routerId, containerIP);

    // Write config to temp file in API container
    await fs.writeFile(configPath, config);

    if (!containerExists) {
      // Create GoBGP container
      const createCmd = `docker run -d \
        --name ${containerName} \
        --network bgp_bgp-network \
        --ip ${containerIP} \
        bgp-gobgp-instance`;

      await execDocker(createCmd);
    }

    // Copy config file into container
    await execDocker(`docker cp ${configPath} ${containerName}:/etc/gobgp/gobgpd.conf`);

    // Restart container to pick up config
    await execDocker(`docker restart ${containerName}`);

    // Wait for daemon to start
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Store instance info
    asInstances.set(asNumber, {
      container_name: containerName,
      router_id: routerId,
      container_ip: containerIP,
      config_path: configPath,
      peers: new Set()
    });

    console.log(`${containerExists ? 'Reconnected to' : 'Created'} AS${asNumber} instance: ${containerName}`);

    broadcast({ type: 'as_created', as: asNumber });
    res.json({ success: true, as: asNumber, router_id: routerId });
  } catch (error) {
    console.error('Error creating AS instance:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /neighbor/enable
 * Enable BGP peering between two AS instances
 */
app.post('/neighbor/enable', async (req, res) => {
  const { local_as, peer_as } = req.body;

  if (!local_as || !peer_as) {
    return res.status(400).json({ error: 'Missing local_as or peer_as' });
  }

  try {
    const localASNum = parseInt(local_as);
    const peerASNum = parseInt(peer_as);

    const localInstance = asInstances.get(localASNum);
    const peerInstance = asInstances.get(peerASNum);

    if (!localInstance || !peerInstance) {
      return res.status(404).json({ error: 'AS instance not found' });
    }

    // Check if peering already exists (idempotent operation)
    const alreadyPeered = localInstance.peers.has(peerASNum) && peerInstance.peers.has(localASNum);

    if (alreadyPeered) {
      console.log(`Peering already exists: AS${localASNum} <-> AS${peerASNum}`);
      return res.json({
        success: true,
        local_as: localASNum,
        peer_as: peerASNum,
        message: 'Peering already established'
      });
    }

    // Add peers to both instances
    localInstance.peers.add(peerASNum);
    peerInstance.peers.add(localASNum);

    // Update both configs and restart
    await Promise.all([
      updateGoBGPConfig(localASNum),
      updateGoBGPConfig(peerASNum)
    ]);

    console.log(`Enabled peering: AS${localASNum} <-> AS${peerASNum}`);

    broadcast({ type: 'neighbor_enabled', local_as: localASNum, peer_as: peerASNum });
    res.json({ success: true, local_as: localASNum, peer_as: peerASNum });
  } catch (error) {
    console.error('Error enabling neighbor:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /neighbor/disable
 * Disable BGP peering between two AS instances
 */
app.post('/neighbor/disable', async (req, res) => {
  const { local_as, peer_as } = req.body;

  if (!local_as || !peer_as) {
    return res.status(400).json({ error: 'Missing local_as or peer_as' });
  }

  try {
    const localASNum = parseInt(local_as);
    const peerASNum = parseInt(peer_as);

    const localInstance = asInstances.get(localASNum);
    const peerInstance = asInstances.get(peerASNum);

    if (!localInstance || !peerInstance) {
      return res.status(404).json({ error: 'AS instance not found' });
    }

    // Remove peers from both instances
    localInstance.peers.delete(peerASNum);
    peerInstance.peers.delete(localASNum);

    // Update both configs and restart
    await Promise.all([
      updateGoBGPConfig(localASNum),
      updateGoBGPConfig(peerASNum)
    ]);

    console.log(`Disabled peering: AS${localASNum} <-> AS${peerASNum}`);

    broadcast({ type: 'neighbor_disabled', local_as: localASNum, peer_as: peerASNum });
    res.json({ success: true, local_as: localASNum, peer_as: peerASNum });
  } catch (error) {
    console.error('Error disabling neighbor:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /prefix/inject
 * Inject a prefix into a specific AS's RIB
 */
app.post('/prefix/inject', async (req, res) => {
  const { as_number, prefix, nexthop, as_path, communities } = req.body;

  if (!as_number || !prefix || !nexthop) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const asNumber = parseInt(as_number);

    let command = `global rib add ${prefix} nexthop ${nexthop} origin igp`;

    if (as_path && as_path.length > 0) {
      command += ` aspath ${as_path.join(',')}`;
    }

    if (communities && communities.length > 0) {
      command += ` community ${communities.join(',')}`;
    }

    await execGoBGP(asNumber, command);

    // Track origin
    routeOrigins.set(prefix, asNumber);

    console.log(`Injected ${prefix} into AS${asNumber}`);

    broadcast({ type: 'prefix_injected', as: asNumber, prefix });
    res.json({ success: true, as: asNumber, prefix });
  } catch (error) {
    console.error('Error injecting prefix:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /prefix/withdraw
 * Withdraw a prefix from a specific AS's RIB
 */
app.post('/prefix/withdraw', async (req, res) => {
  const { as_number, prefix } = req.body;

  if (!as_number || !prefix) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const asNumber = parseInt(as_number);

    await execGoBGP(asNumber, `global rib del ${prefix}`);

    routeOrigins.delete(prefix);

    console.log(`Withdrew ${prefix} from AS${asNumber}`);

    broadcast({ type: 'prefix_withdrawn', as: asNumber, prefix });
    res.json({ success: true, as: asNumber, prefix });
  } catch (error) {
    console.error('Error withdrawing prefix:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /policy/apply
 * Apply import or export policy to an AS
 */
app.post('/policy/apply', async (req, res) => {
  const { as_number, policy_type, value, direction, neighbor, prefix } = req.body;

  if (!as_number || !policy_type || value === undefined || !direction) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const asNumber = parseInt(as_number);

    // Store policy
    if (!bgpPolicies.has(asNumber)) {
      bgpPolicies.set(asNumber, []);
    }

    const policy = {
      type: policy_type,
      value: parseFloat(value) || value,
      direction, // 'import' or 'export'
      neighbor: neighbor ? parseInt(neighbor) : null,
      prefix: prefix || null,
      created_at: new Date().toISOString()
    };

    bgpPolicies.get(asNumber).push(policy);

    console.log(`Applying ${direction} ${policy_type} policy to AS${asNumber}:`, policy);

    // Update GoBGP config and restart to apply policy
    await updateGoBGPConfig(asNumber);

    broadcast({ type: 'policy_applied', as: asNumber, policy });
    res.json({ success: true, as: asNumber, policy });
  } catch (error) {
    console.error('Error applying policy:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /routes
 * Get routes from a specific AS's RIB
 */
app.get('/routes', async (req, res) => {
  try {
    const asNumber = req.query.as ? parseInt(req.query.as) : null;

    if (!asNumber) {
      return res.status(400).json({ error: 'Missing as parameter' });
    }

    const output = await execGoBGP(asNumber, 'global rib -j');
    const routes = [];

    if (!output || output.includes('Network not in table')) {
      return res.json({ routes: [] });
    }

    const ribs = JSON.parse(output);

    for (const [prefix, paths] of Object.entries(ribs)) {
      if (paths && paths.length > 0) {
        const path = paths[0];

        // Extract BGP attributes
        let nexthop = null;
        let as_path = null;
        let local_pref = null;
        let med = null;
        let communities = [];

        if (path.attrs) {
          for (const attr of path.attrs) {
            if (attr.type === 3) { // Next hop
              nexthop = attr.nexthop;
            } else if (attr.type === 2) { // AS path
              if (attr.as_paths && attr.as_paths.length > 0) {
                const asns = attr.as_paths.flatMap(segment => segment.asns || []);
                as_path = asns.join(' ');
              }
            } else if (attr.type === 5) { // Local pref
              local_pref = attr.value;
            } else if (attr.type === 4) { // MED
              med = attr.metric;
            } else if (attr.type === 8) { // Communities
              if (attr.communities && attr.communities.length > 0) {
                communities = attr.communities.map(c => {
                  // Convert community number to AS:Value format
                  const asn = (c >> 16) & 0xFFFF;
                  const value = c & 0xFFFF;
                  return `${asn}:${value}`;
                });
              }
            }
          }
        }

        routes.push({
          prefix,
          nexthop,
          as_path: as_path || null,
          best: path.best || false,
          source_as: routeOrigins.get(prefix) || null,
          local_pref,
          med,
          communities
        });
      }
    }

    res.json({ routes });
  } catch (error) {
    console.error('Error getting routes:', error);
    res.json({ routes: [] });
  }
});

/**
 * GET /adj-rib
 * Get Adj-RIB-In or Adj-RIB-Out for a specific neighbor
 */
app.get('/adj-rib', async (req, res) => {
  try {
    const asNumber = req.query.as ? parseInt(req.query.as) : null;
    const neighbor = req.query.neighbor ? parseInt(req.query.neighbor) : null;
    const direction = req.query.direction || 'in'; // 'in' or 'out'

    if (!asNumber || !neighbor) {
      return res.status(400).json({ error: 'Missing as or neighbor parameter' });
    }

    const neighborInstance = asInstances.get(neighbor);
    if (!neighborInstance) {
      return res.status(404).json({ error: 'Neighbor AS not found' });
    }

    const command = direction === 'in'
      ? `neighbor ${neighborInstance.router_id} adj-in`
      : `neighbor ${neighborInstance.router_id} adj-out`;

    const output = await execGoBGP(asNumber, command);
    const routes = [];

    if (!output || output.includes('Network not in table')) {
      return res.json({ routes: [] });
    }

    const lines = output.trim().split('\n');

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        const prefix = parts[0];
        const nexthop = parts[1];
        let as_path_parts = [];

        for (let j = 2; j < parts.length; j++) {
          if (parts[j].match(/^\d{2}:\d{2}:\d{2}$/)) {
            break;
          }
          as_path_parts.push(parts[j]);
        }
        const as_path = as_path_parts.join(' ');

        routes.push({
          prefix,
          nexthop,
          as_path: as_path || null
        });
      }
    }

    res.json({ routes, direction });
  } catch (error) {
    console.error('Error getting adj-rib:', error);
    res.json({ routes: [], direction: req.query.direction || 'in' });
  }
});

/**
 * GET /nlri
 * Get NLRI (Network Layer Reachability Information) - routes being advertised between two AS
 */
app.get('/nlri', async (req, res) => {
  try {
    const source = req.query.source ? parseInt(req.query.source) : null;
    const target = req.query.target ? parseInt(req.query.target) : null;

    if (!source || !target) {
      return res.status(400).json({ error: 'Missing source or target parameter' });
    }

    const sourceInstance = asInstances.get(source);
    const targetInstance = asInstances.get(target);

    if (!sourceInstance || !targetInstance) {
      return res.status(404).json({ error: 'Source or target AS not found' });
    }

    // Get adj-rib-out from source to see what routes are being advertised to target
    const command = `neighbor ${targetInstance.container_ip} adj-out -j`;

    try {
      const output = await execGoBGP(source, command);
      const announcements = [];

      if (output && !output.includes('Network not in table')) {
        const ribs = JSON.parse(output);

        for (const [prefix, paths] of Object.entries(ribs)) {
          if (paths && paths.length > 0) {
            const path = paths[0];

            // Extract BGP attributes
            let nexthop = null;
            let as_path = null;
            let local_pref = null;
            let med = null;
            let communities = [];

            if (path.attrs) {
              for (const attr of path.attrs) {
                if (attr.type === 3) { // Next hop
                  nexthop = attr.nexthop;
                } else if (attr.type === 2) { // AS path
                  if (attr.as_paths && attr.as_paths.length > 0) {
                    const asns = attr.as_paths.flatMap(segment => segment.asns || []);
                    as_path = asns.join(' ');
                  }
                } else if (attr.type === 5) { // Local pref
                  local_pref = attr.value;
                } else if (attr.type === 4) { // MED
                  med = attr.metric;
                } else if (attr.type === 8) { // Communities
                  if (attr.communities && attr.communities.length > 0) {
                    communities = attr.communities.map(c => {
                      // Convert community number to AS:Value format
                      const asn = (c >> 16) & 0xFFFF;
                      const value = c & 0xFFFF;
                      return `${asn}:${value}`;
                    });
                  }
                }
              }
            }

            announcements.push({
              prefix: prefix,
              nexthop: nexthop,
              as_path: as_path,
              local_pref: local_pref,
              med: med,
              communities: communities
            });
          }
        }
      }

      res.json({
        source,
        target,
        announcements,
        withdrawals: [] // Future: track route withdrawals
      });
    } catch (execError) {
      // If neighbor not found or not established, return empty
      res.json({
        source,
        target,
        announcements: [],
        withdrawals: []
      });
    }
  } catch (error) {
    console.error('Error getting NLRI:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /neighbors
 * Get all BGP neighbors for a specific AS
 */
app.get('/neighbors', async (req, res) => {
  try {
    const asNumber = req.query.as ? parseInt(req.query.as) : null;

    if (!asNumber) {
      return res.status(400).json({ error: 'Missing as parameter' });
    }

    const output = await execGoBGP(asNumber, 'neighbor');
    const neighbors = [];

    if (!output || output.trim() === '') {
      return res.json({ neighbors: [] });
    }

    const lines = output.trim().split('\n');

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        neighbors.push({
          address: parts[0],
          as: parseInt(parts[1]),
          state: parts[3] || 'UNKNOWN'
        });
      }
    }

    res.json({ neighbors });
  } catch (error) {
    console.error('Error getting neighbors:', error);
    res.json({ neighbors: [] });
  }
});

/**
 * GET /policies
 * Get policies for a specific AS
 */
app.get('/policies', async (req, res) => {
  try {
    const asNumber = req.query.as ? parseInt(req.query.as) : null;

    if (!asNumber) {
      return res.status(400).json({ error: 'Missing as parameter' });
    }

    const policies = bgpPolicies.get(asNumber) || [];
    res.json({ as: asNumber, policies });
  } catch (error) {
    console.error('Error getting policies:', error);
    res.json({ policies: [] });
  }
});

/**
 * DELETE /policy/delete
 * Delete a policy for a specific AS
 */
app.delete('/policy/delete', async (req, res) => {
  try {
    const { as_number, policy_index } = req.body;

    if (!as_number || policy_index === undefined) {
      return res.status(400).json({ error: 'Missing required fields: as_number, policy_index' });
    }

    const asNumber = parseInt(as_number);
    const policies = bgpPolicies.get(asNumber) || [];

    if (policy_index < 0 || policy_index >= policies.length) {
      return res.status(400).json({ error: 'Invalid policy index' });
    }

    // Remove the policy
    policies.splice(policy_index, 1);
    bgpPolicies.set(asNumber, policies);

    // Regenerate the config and restart the container
    const instance = asInstances.get(asNumber);
    if (!instance) {
      return res.status(404).json({ error: 'AS instance not found' });
    }

    await generateGoBGPConfig(asNumber, instance.router_id, Array.from(instance.peers), policies);
    await restartASContainer(asNumber);

    console.log(`Deleted policy at index ${policy_index} from AS${asNumber}`);

    broadcast({ type: 'policy_deleted', as: asNumber, policy_index });
    res.json({ success: true, as: asNumber, policies });
  } catch (error) {
    console.error('Error deleting policy:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /as/list
 * List all AS instances
 */
app.get('/as/list', async (req, res) => {
  try {
    const asList = [];
    asInstances.forEach((instance, asNumber) => {
      asList.push({
        as: asNumber,
        router_id: instance.router_id,
        container: instance.container_name,
        peers: Array.from(instance.peers)
      });
    });

    res.json({ as_list: asList });
  } catch (error) {
    console.error('Error listing AS instances:', error);
    res.json({ as_list: [] });
  }
});

/**
 * GET /health
 * Health check
 */
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// HTTP server setup
const server = app.listen(PORT, async () => {
  console.log(`BGP Sandbox API running on port ${PORT}`);
  console.log('Multi-instance GoBGP mode enabled');

  // Discover existing AS containers on startup
  await discoverExistingContainers();
});

// WebSocket upgrade
server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});
