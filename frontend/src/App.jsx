import { useState, useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import './App.css';

function App() {
  // Read URL parameters
  const urlParams = new URLSearchParams(window.location.search);
  const initialPeerCount = parseInt(urlParams.get('peers')) || 4;
  const bgpType = urlParams.get('type') || 'eBGP';
  const localAS = parseInt(urlParams.get('as')) || 65001;

  const [routes, setRoutes] = useState([]);
  const [neighbors, setNeighbors] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [selectedAS, setSelectedAS] = useState(null);
  const [selectedASNumber, setSelectedASNumber] = useState(null);
  const [policyType, setPolicyType] = useState('local-pref');
  const [policyValue, setPolicyValue] = useState('');
  const [policyDirection, setPolicyDirection] = useState('import');
  const [prefix, setPrefix] = useState('192.168.1.0/24');
  const [nexthop, setNexthop] = useState('10.0.100.1');
  const [communities, setCommunities] = useState('');
  const [peerCount, setPeerCount] = useState(initialPeerCount);
  const [showHelp, setShowHelp] = useState(true);
  const [activeTab, setActiveTab] = useState('config');
  const [showNLRIModal, setShowNLRIModal] = useState(false);
  const [nlriData, setNlriData] = useState(null);
  const [saucePackets, setSaucePackets] = useState([]);
  const [animatingPackets, setAnimatingPackets] = useState(new Set());
  const cyRef = useRef(null);
  const containerRef = useRef(null);
  const wsRef = useRef(null);

  const API_BASE = 'http://localhost:8080';
  const WS_URL = 'ws://localhost:8080';

  // Generate dynamic AS topology based on peer count
  // Uses localAS as the starting point and creates adjacent AS numbers
  const generateTopology = (count) => {
    const topology = [];
    const centerX = 400;
    const centerY = 300;
    const radius = 180;

    for (let i = 0; i < count; i++) {
      const angle = (i * 2 * Math.PI) / count - Math.PI / 2;
      const x = centerX + radius * Math.cos(angle);
      const y = centerY + radius * Math.sin(angle);

      let asNumber;

      if (bgpType === 'iBGP') {
        // All routers in same AS
        asNumber = localAS;
      } else if (bgpType === 'mixed') {
        // For mixed mode: split routers into 2 groups with same AS
        // First half gets localAS, second half gets localAS+1
        asNumber = i < Math.floor(count / 2) ? localAS : localAS + 1;
      } else {
        // eBGP: all different AS numbers
        asNumber = localAS + i;
      }

      topology.push({
        id: `AS${asNumber}-${i}`,  // Add index to ensure unique IDs
        label: `AS ${asNumber}`,
        x: x,
        y: y,
        asNumber: asNumber,
        routerIndex: i
      });
    }

    return topology;
  };

  // Create AS instances when topology changes
  useEffect(() => {
    const createASInstances = async () => {
      // Get unique AS numbers to avoid creating duplicates
      const uniqueASNumbers = [...new Set(asTopology.map(node => node.asNumber))];

      for (const asNumber of uniqueASNumbers) {
        try {
          await fetch(`${API_BASE}/as/create`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ as_number: asNumber })
          });
        } catch (error) {
          console.error(`Error creating AS${asNumber}:`, error);
        }
      }
    };

    createASInstances();
  }, [peerCount]);

  // Generate mesh connections between all AS nodes
  const generateConnections = (topology) => {
    const connections = [];

    for (let i = 0; i < topology.length; i++) {
      for (let j = i + 1; j < topology.length; j++) {
        connections.push({
          source: topology[i].id,
          target: topology[j].id,
          enabled: false
        });
      }
    }

    return connections;
  };

  const asTopology = generateTopology(peerCount);
  const asConnections = generateConnections(asTopology);

  // Initialize and update Cytoscape graph when peerCount changes
  useEffect(() => {
    if (!containerRef.current) return;

    // Destroy existing graph if it exists
    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements: [
        // Nodes
        ...asTopology.map(as => ({
          data: { id: as.id, label: as.label, asNumber: as.asNumber },
          position: { x: as.x, y: as.y }
        })),
        // Edges
        ...asConnections.map((conn, idx) => ({
          data: {
            id: `edge-${idx}`,
            source: conn.source,
            target: conn.target,
            enabled: conn.enabled
          }
        }))
      ],
      style: [
        {
          selector: 'node',
          style: {
            'shape': 'round-rectangle',
            'background-color': '#1e293b',
            'label': 'data(label)',
            'color': '#e2e8f0',
            'text-valign': 'center',
            'text-halign': 'center',
            'width': 110,
            'height': 110,
            'font-size': 16,
            'font-weight': 'bold',
            'border-width': 3,
            'border-color': '#3b82f6',
            'text-outline-width': 2,
            'text-outline-color': '#0f172a'
          }
        },
        {
          selector: 'node:selected',
          style: {
            'background-color': '#1e293b',
            'border-width': 4,
            'border-color': '#10b981',
            'color': '#10b981'
          }
        },
        {
          selector: 'node:active',
          style: {
            'overlay-opacity': 0.2,
            'overlay-color': '#10b981'
          }
        },
        {
          selector: 'edge',
          style: {
            'width': 3,
            'line-color': '#334155',
            'target-arrow-color': '#334155',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'opacity': 0.4
          }
        },
        {
          selector: 'edge.enabled',
          style: {
            'line-color': '#10b981',
            'target-arrow-color': '#10b981',
            'opacity': 1,
            'width': 4
          }
        },
        {
          selector: 'edge.best-path',
          style: {
            'width': 6,
            'line-color': '#3b82f6',
            'target-arrow-color': '#3b82f6',
            'opacity': 1
          }
        },
        {
          selector: 'edge:selected',
          style: {
            'overlay-opacity': 0.2,
            'overlay-color': '#10b981'
          }
        }
      ],
      layout: {
        name: 'preset'
      },
      userZoomingEnabled: true,
      userPanningEnabled: true,
      boxSelectionEnabled: false
    });

    // Node click handler
    cy.on('tap', 'node', (evt) => {
      const node = evt.target;
      setSelectedAS(node.id());
      setSelectedASNumber(node.data('asNumber'));
      setActiveTab('inject');
    });

    // Edge click handler
    cy.on('tap', 'edge', async (evt) => {
      const edge = evt.target;
      const hasEnabledClass = edge.hasClass('enabled');

      if (hasEnabledClass) {
        edge.removeClass('enabled');
        await disableNeighbor(edge.data('source'), edge.data('target'));
      } else {
        edge.addClass('enabled');
        await enableNeighbor(edge.data('source'), edge.data('target'));
      }

      // Update sauce packets after edge state changes
      updateSaucePackets();

      // Refetch routes with current AS filter since BGP sessions changed
      if (selectedASNumber) {
        fetchRoutes(selectedASNumber);
      }
    });

    cyRef.current = cy;

    // Update sauce packet positions
    updateSaucePackets();

    return () => {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [peerCount]);

  // Update sauce packet positions when graph changes
  const updateSaucePackets = () => {
    if (!cyRef.current) return;

    const packets = [];
    cyRef.current.edges('.enabled').forEach((edge) => {
      const sourceNode = edge.source();
      const targetNode = edge.target();

      // Get midpoint of edge in screen coordinates
      const sourcePos = sourceNode.renderedPosition();
      const targetPos = targetNode.renderedPosition();
      const midX = (sourcePos.x + targetPos.x) / 2;
      const midY = (sourcePos.y + targetPos.y) / 2;

      packets.push({
        id: edge.id(),
        x: midX,
        y: midY,
        source: cyRef.current.$id(edge.data('source')).data('asNumber'),
        target: cyRef.current.$id(edge.data('target')).data('asNumber')
      });
    });

    setSaucePackets(packets);
  };

  // Listen for graph position changes
  useEffect(() => {
    if (!cyRef.current) return;

    const cy = cyRef.current;
    cy.on('position pan zoom', updateSaucePackets);

    return () => {
      cy.off('position pan zoom', updateSaucePackets);
    };
  }, [cyRef.current]);

  // Handle sauce packet click
  const handleSaucePacketClick = async (edgeId, source, target) => {
    try {
      const response = await fetch(`${API_BASE}/nlri?source=${source}&target=${target}`);
      const data = await response.json();
      setNlriData({
        ...data,
        source,
        target
      });
      setShowNLRIModal(true);
    } catch (error) {
      console.error('Error fetching NLRI data:', error);
    }
  };

  // WebSocket connection
  useEffect(() => {
    const ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      console.log('WebSocket connected');
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      console.log('WebSocket message:', data);

      if (data.type === 'neighbor_enabled' || data.type === 'neighbor_disabled') {
        fetchNeighbors();
        // Refetch routes since BGP sessions changed
        if (selectedASNumber) {
          fetchRoutes(selectedASNumber);
        }
      } else if (data.type === 'prefix_injected' || data.type === 'prefix_withdrawn') {
        if (selectedASNumber) {
          fetchRoutes(selectedASNumber);
        }

        // Animate packets for all peering connections involving this AS
        if (data.as) {
          const affectedEdges = new Set();
          cyRef.current?.edges().forEach(edge => {
            const source = edge.source().data('asNumber');
            const target = edge.target().data('asNumber');
            if (source === data.as || target === data.as) {
              affectedEdges.add(edge.id());
            }
          });

          setAnimatingPackets(affectedEdges);
          setTimeout(() => setAnimatingPackets(new Set()), 2000);
        }
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };

    ws.onclose = () => {
      console.log('WebSocket disconnected');
    };

    wsRef.current = ws;

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  // Fetch routes (optionally filtered by AS)
  const fetchRoutes = async (asNumber = null) => {
    try {
      const url = asNumber
        ? `${API_BASE}/routes?as=${asNumber}`
        : `${API_BASE}/routes`;
      const response = await fetch(url);
      const data = await response.json();
      setRoutes(data.routes || []);
    } catch (error) {
      console.error('Error fetching routes:', error);
    }
  };

  // Fetch neighbors
  const fetchNeighbors = async (asNumber = null) => {
    if (!asNumber) return;

    try {
      const response = await fetch(`${API_BASE}/neighbors?as=${asNumber}`);
      const data = await response.json();
      setNeighbors(data.neighbors || []);
    } catch (error) {
      console.error('Error fetching neighbors:', error);
    }
  };

  // Fetch policies
  const fetchPolicies = async (asNumber = null) => {
    try {
      const url = asNumber
        ? `${API_BASE}/policies?as=${asNumber}`
        : `${API_BASE}/policies`;
      const response = await fetch(url);
      const data = await response.json();
      setPolicies(data.policies || []);
    } catch (error) {
      console.error('Error fetching policies:', error);
    }
  };

  // Enable neighbor
  const enableNeighbor = async (source, target) => {
    try {
      const localAS = cyRef.current.$id(source).data('asNumber');
      const peerAS = cyRef.current.$id(target).data('asNumber');

      await fetch(`${API_BASE}/neighbor/enable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          local_as: localAS,
          peer_as: peerAS
        })
      });

      // Refetch neighbors if we have a selected AS
      if (selectedASNumber) {
        fetchNeighbors(selectedASNumber);
      }
    } catch (error) {
      console.error('Error enabling neighbor:', error);
    }
  };

  // Disable neighbor
  const disableNeighbor = async (source, target) => {
    try {
      const localAS = cyRef.current.$id(source).data('asNumber');
      const peerAS = cyRef.current.$id(target).data('asNumber');

      await fetch(`${API_BASE}/neighbor/disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          local_as: localAS,
          peer_as: peerAS
        })
      });

      // Refetch neighbors if we have a selected AS
      if (selectedASNumber) {
        fetchNeighbors(selectedASNumber);
      }
    } catch (error) {
      console.error('Error disabling neighbor:', error);
    }
  };

  // Inject prefix
  const handleInjectPrefix = async () => {
    if (!prefix || !nexthop) {
      alert('Please enter both prefix and next hop');
      return;
    }

    if (!selectedAS) {
      alert('Please select an AS node first');
      return;
    }

    try {
      const body = {
        as_number: selectedASNumber,
        prefix,
        nexthop,
        as_path: [selectedASNumber]
      };

      // Add communities if provided
      if (communities && communities.trim()) {
        body.communities = communities.split(',').map(c => c.trim());
      }

      await fetch(`${API_BASE}/prefix/inject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      fetchRoutes(selectedASNumber);
      setActiveTab('routes');
    } catch (error) {
      console.error('Error injecting prefix:', error);
      alert('Failed to inject prefix. Make sure the API is running.');
    }
  };

  // Delete policy
  const handleDeletePolicy = async (policyIndex) => {
    if (!selectedAS) {
      alert('Please select an AS node first');
      return;
    }

    try {
      await fetch(`${API_BASE}/policy/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          as_number: selectedASNumber,
          policy_index: policyIndex
        })
      });

      // Refresh policies
      fetchPolicies(selectedASNumber);
    } catch (error) {
      console.error('Error deleting policy:', error);
      alert('Failed to delete policy. Make sure the API is running.');
    }
  };

  // Apply policy
  const handleApplyPolicy = async () => {
    if (!policyValue) {
      alert('Please enter a policy value');
      return;
    }

    if (!selectedAS) {
      alert('Please select an AS node first');
      return;
    }

    try {
      await fetch(`${API_BASE}/policy/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          as_number: selectedASNumber,
          policy_type: policyType,
          value: policyValue,
          direction: policyDirection
        })
      });
      setPolicyValue('');

      // Refetch policies and routes to reflect changes
      fetchPolicies(selectedASNumber);
      fetchRoutes(selectedASNumber);

      alert(`${policyDirection} ${policyType} policy applied: ${policyValue}`);
    } catch (error) {
      console.error('Error applying policy:', error);
      alert('Failed to apply policy');
    }
  };

  // Fetch data when AS is selected
  useEffect(() => {
    if (selectedASNumber) {
      fetchRoutes(selectedASNumber);
      fetchNeighbors(selectedASNumber);
      fetchPolicies(selectedASNumber);
    }
  }, [selectedASNumber]);

  // Auto-refresh routes and neighbors
  useEffect(() => {
    const interval = setInterval(() => {
      if (selectedASNumber) {
        fetchRoutes(selectedASNumber);
        fetchNeighbors(selectedASNumber);
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [selectedASNumber]);

  return (
    <div className="app">
      <header className="header">
        <div className="header-content">
          <div>
            <h1>🌐 BGP Sandbox</h1>
            <p>Interactive Border Gateway Protocol Learning Environment</p>
          </div>
          <div className="stats">
            <div className="stat-item">
              <div className="stat-label">Session Type</div>
              <div className="stat-value">{bgpType}</div>
            </div>
            <div className="stat-item">
              <div className="stat-label">AS Range</div>
              <div className="stat-value">{localAS} - {localAS + peerCount - 1}</div>
            </div>
            <div className="stat-item">
              <div className="stat-label">Active Sessions</div>
              <div className="stat-value">{neighbors.length}</div>
            </div>
          </div>
        </div>
      </header>

      {showHelp && (
        <div className="help-banner">
          <div className="help-content">
            <strong>💡 Quick Start:</strong> Click AS nodes to select them • Click edges to enable/disable BGP sessions • Inject prefixes to see routing in action
          </div>
          <button className="close-help" onClick={() => setShowHelp(false)}>Dismiss</button>
        </div>
      )}

      <div className="main-content">
        <div className="graph-container">
          <div id="cy" ref={containerRef}></div>

          {/* Sauce packet overlays */}
          {saucePackets.map((packet) => (
            <div
              key={packet.id}
              className={`sauce-packet ${animatingPackets.has(packet.id) ? 'animating' : ''}`}
              style={{
                left: `${packet.x}px`,
                top: `${packet.y}px`
              }}
              onClick={() => handleSaucePacketClick(packet.id, packet.source, packet.target)}
              title="Click to view BGP UPDATE messages"
            >
              <div className="sauce-packet-inner"></div>
            </div>
          ))}

          <div className="legend">
            <h4>Legend</h4>
            <div className="legend-item">
              <div className="legend-icon node"></div>
              <span>Router Node</span>
            </div>
            <div className="legend-item">
              <div className="legend-icon selected"></div>
              <span>Selected</span>
            </div>
            <div className="legend-item">
              <div className="legend-line active"></div>
              <span>Active BGP Session</span>
            </div>
            <div className="legend-item">
              <div className="legend-line inactive"></div>
              <span>Inactive</span>
            </div>
          </div>
        </div>

        <div className="right-panel">
          <div className="panel">
            <div className="panel-tabs">
              <button
                className={`tab ${activeTab === 'config' ? 'active' : ''}`}
                onClick={() => setActiveTab('config')}
              >
                ⚙️ Config
              </button>
              <button
                className={`tab ${activeTab === 'inject' ? 'active' : ''}`}
                onClick={() => setActiveTab('inject')}
              >
                📤 Inject
              </button>
              <button
                className={`tab ${activeTab === 'policy' ? 'active' : ''}`}
                onClick={() => setActiveTab('policy')}
              >
                📋 Policy
              </button>
              <button
                className={`tab ${activeTab === 'routes' ? 'active' : ''}`}
                onClick={() => setActiveTab('routes')}
              >
                🗺️ Routes ({routes.length})
              </button>
            </div>

            <div className="panel-content">
            {activeTab === 'config' && (
              <div className="panel-section">
                <h3>Network Configuration</h3>
                <div className="config-grid">
                  <div className="config-item">
                    <label>AS Peers</label>
                    <div className="peer-controls">
                      <button
                        onClick={() => setPeerCount(Math.max(2, peerCount - 1))}
                        disabled={peerCount <= 2}
                      >
                        −
                      </button>
                      <span className="peer-count">{peerCount}</span>
                      <button
                        onClick={() => setPeerCount(Math.min(10, peerCount + 1))}
                        disabled={peerCount >= 10}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="config-item">
                    <label>Selected AS</label>
                    <div className="selected-as">{selectedAS || 'Click a node'}</div>
                  </div>
                </div>

                <h3 style={{ marginTop: '1.5rem' }}>BGP Neighbors</h3>
                <div className="neighbors-list">
                  {neighbors.length === 0 && (
                    <div className="empty-state">No active neighbors. Click edges to establish sessions.</div>
                  )}
                  {neighbors.map((neighbor, idx) => (
                    <div key={idx} className="neighbor-card">
                      <div className="neighbor-as">AS {neighbor.as}</div>
                      <div className="neighbor-address">{neighbor.address}</div>
                      <div className="neighbor-state">
                        {neighbor.state?.session_state || 'UNKNOWN'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'inject' && (
              <div className="panel-section">
                <h3>Inject Prefix</h3>
                {!selectedAS && (
                  <div className="info-box">
                    ℹ️ Select an AS node first by clicking on it in the graph
                  </div>
                )}
                <div className="form-group">
                  <label>Source AS</label>
                  <input
                    type="text"
                    value={selectedAS || ''}
                    disabled
                    placeholder="Select an AS node"
                  />
                </div>
                <div className="form-group">
                  <label>Prefix (CIDR)</label>
                  <input
                    type="text"
                    placeholder="e.g., 192.168.1.0/24"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>Next Hop IP</label>
                  <input
                    type="text"
                    placeholder="e.g., 10.0.100.1"
                    value={nexthop}
                    onChange={(e) => setNexthop(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>Communities (optional)</label>
                  <input
                    type="text"
                    placeholder="e.g., 65001:100, 65001:200"
                    value={communities}
                    onChange={(e) => setCommunities(e.target.value)}
                  />
                  <small style={{color: '#94a3b8', fontSize: '0.75rem', marginTop: '0.25rem', display: 'block'}}>
                    Comma-separated AS:Value pairs
                  </small>
                </div>
                <button
                  className="primary-button"
                  onClick={handleInjectPrefix}
                  disabled={!selectedAS}
                >
                  Inject Prefix
                </button>

                <div className="help-text">
                  💡 Injecting a prefix announces it from the selected AS to its neighbors
                </div>
              </div>
            )}

            {activeTab === 'policy' && (
              <div className="panel-section">
                <h3>Apply BGP Policy</h3>
                {!selectedAS && (
                  <div className="info-box">
                    ℹ️ Select an AS node first by clicking on it in the graph
                  </div>
                )}
                <div className="form-group">
                  <label>Target AS</label>
                  <input
                    type="text"
                    value={selectedAS || ''}
                    disabled
                    placeholder="Select an AS node"
                  />
                </div>
                <div className="form-group">
                  <label>Direction</label>
                  <select value={policyDirection} onChange={(e) => setPolicyDirection(e.target.value)}>
                    <option value="import">Import (Incoming routes)</option>
                    <option value="export">Export (Outgoing routes)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Policy Type</label>
                  <select value={policyType} onChange={(e) => setPolicyType(e.target.value)}>
                    <option value="local-pref">Local Preference</option>
                    <option value="as-path-prepend">AS Path Prepend</option>
                    <option value="med">MED (Multi-Exit Discriminator)</option>
                    <option value="community">Community String</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Value</label>
                  <input
                    type="text"
                    placeholder={
                      policyType === 'local-pref' ? 'e.g., 200' :
                      policyType === 'med' ? 'e.g., 50' :
                      policyType === 'community' ? 'e.g., 65001:100' :
                      'e.g., AS number'
                    }
                    value={policyValue}
                    onChange={(e) => setPolicyValue(e.target.value)}
                  />
                </div>
                <button
                  className="primary-button"
                  onClick={handleApplyPolicy}
                  disabled={!selectedAS}
                >
                  Apply Policy
                </button>

                <div className="policy-info">
                  <h4>Policy Types:</h4>
                  <ul>
                    <li><strong>Local Pref:</strong> Higher values preferred (default: 100)</li>
                    <li><strong>AS Path Prepend:</strong> Makes path longer (less preferred)</li>
                    <li><strong>MED:</strong> Lower values preferred</li>
                    <li><strong>Community:</strong> Tags for route filtering</li>
                  </ul>
                </div>

                {selectedAS && policies.length > 0 && (
                  <>
                    <h3 style={{ marginTop: '1.5rem' }}>Active Policies</h3>
                    <div className="policies-list">
                      {policies.map((policy, idx) => (
                        <div key={idx} className="policy-card">
                          <div className="policy-header">
                            <span className="policy-type">{policy.type}</span>
                            <span className="policy-value">{policy.value}</span>
                            <button
                              className="delete-policy-btn"
                              onClick={() => handleDeletePolicy(idx)}
                              title="Delete policy"
                            >
                              ✕
                            </button>
                          </div>
                          <div className="policy-details">
                            <div className="policy-detail">
                              <span className="detail-label">Direction:</span>
                              <span className="detail-value">{policy.direction}</span>
                            </div>
                            {policy.prefix && (
                              <div className="policy-detail">
                                <span className="detail-label">Prefix:</span>
                                <span className="detail-value">{policy.prefix}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'routes' && (
              <div className="panel-section">
                <h3>Routing Table {selectedAS && `- ${selectedAS}`}</h3>
                <div className="routes-list">
                  {(() => {
                    // Routes are already filtered by backend based on selected AS
                    if (routes.length === 0) {
                      return (
                        <div className="empty-state">
                          {selectedAS
                            ? `No routes visible to ${selectedAS}. Inject a route from this AS or a connected neighbor!`
                            : 'No routes yet. Select an AS and inject a prefix to get started!'}
                        </div>
                      );
                    }

                    return routes.map((route, idx) => (
                      <div key={idx} className="route-card">
                        <div className="route-prefix">{route.prefix}</div>
                        {route.source_as && (
                          <div className="route-source">
                            <span className="source-label">Origin:</span>
                            <span className="source-value">AS{route.source_as}</span>
                          </div>
                        )}
                        <div className="route-paths">
                          {route.paths ? (
                            route.paths.map((path, pidx) => (
                              <div key={pidx} className={`path ${path.best ? 'best-path' : ''}`}>
                                <span className="path-label">
                                  {path.best && '⭐ '}Next Hop:
                                </span>
                                <span className="path-value">{path.nexthop}</span>
                                {path.as_path && (
                                  <span className="path-attr">AS Path: {path.as_path}</span>
                                )}
                                {path.local_pref && (
                                  <span className="path-attr">LP: {path.local_pref}</span>
                                )}
                              </div>
                            ))
                          ) : (
                            <div className={`path ${route.best ? 'best-path' : ''}`}>
                              <span className="path-label">
                                {route.best && '⭐ '}Next Hop:
                              </span>
                              <span className="path-value">{route.nexthop}</span>
                              {route.as_path && (
                                <span className="path-attr">AS Path: {route.as_path}</span>
                              )}
                              {route.local_pref && (
                                <span className="path-attr">Local Pref: {route.local_pref}</span>
                              )}
                              {route.med !== null && route.med !== undefined && (
                                <span className="path-attr">MED: {route.med}</span>
                              )}
                              {route.communities && route.communities.length > 0 && (
                                <span className="path-attr">Communities: {route.communities.join(', ')}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>

      {/* NLRI Modal */}
      {showNLRIModal && nlriData && (
        <div className="modal-overlay" onClick={() => setShowNLRIModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🌐 BGP UPDATE Messages</h2>
              <button className="modal-close" onClick={() => setShowNLRIModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="nlri-header">
                <div className="nlri-peer">
                  <span className="peer-label">From:</span>
                  <span className="peer-value">{nlriData.source}</span>
                </div>
                <div className="nlri-arrow">→</div>
                <div className="nlri-peer">
                  <span className="peer-label">To:</span>
                  <span className="peer-value">{nlriData.target}</span>
                </div>
              </div>

              {nlriData.announcements && nlriData.announcements.length > 0 && (
                <div className="nlri-section">
                  <h3>📢 Route Announcements (NLRI)</h3>
                  {nlriData.announcements.map((announcement, idx) => (
                    <div key={idx} className="nlri-item">
                      <div className="nlri-prefix">{announcement.prefix}</div>
                      <div className="nlri-attributes">
                        <div className="nlri-attr">
                          <span className="attr-label">Next Hop:</span>
                          <span className="attr-value">{announcement.nexthop}</span>
                        </div>
                        {announcement.as_path && (
                          <div className="nlri-attr">
                            <span className="attr-label">AS Path:</span>
                            <span className="attr-value">{announcement.as_path}</span>
                          </div>
                        )}
                        {announcement.local_pref && (
                          <div className="nlri-attr">
                            <span className="attr-label">Local Pref:</span>
                            <span className="attr-value">{announcement.local_pref}</span>
                          </div>
                        )}
                        {announcement.med && (
                          <div className="nlri-attr">
                            <span className="attr-label">MED:</span>
                            <span className="attr-value">{announcement.med}</span>
                          </div>
                        )}
                        {announcement.origin && (
                          <div className="nlri-attr">
                            <span className="attr-label">Origin:</span>
                            <span className="attr-value">{announcement.origin}</span>
                          </div>
                        )}
                        {announcement.communities && announcement.communities.length > 0 && (
                          <div className="nlri-attr">
                            <span className="attr-label">Communities:</span>
                            <span className="attr-value">{announcement.communities.join(', ')}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {nlriData.withdrawals && nlriData.withdrawals.length > 0 && (
                <div className="nlri-section">
                  <h3>🚫 Route Withdrawals</h3>
                  {nlriData.withdrawals.map((withdrawal, idx) => (
                    <div key={idx} className="nlri-item withdrawal">
                      <div className="nlri-prefix">{withdrawal.prefix}</div>
                    </div>
                  ))}
                </div>
              )}

              {(!nlriData.announcements || nlriData.announcements.length === 0) &&
               (!nlriData.withdrawals || nlriData.withdrawals.length === 0) && (
                <div className="empty-state">
                  No BGP UPDATE messages on this session yet. Inject routes to see them propagate!
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
