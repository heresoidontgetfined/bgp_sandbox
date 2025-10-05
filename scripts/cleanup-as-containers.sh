#!/bin/bash
# Clean up all dynamically created AS containers

echo "Cleaning up AS containers..."
docker ps -a --filter "name=bgp-as" --format "{{.Names}}" | while read container; do
    echo "Removing $container..."
    docker rm -f "$container" 2>/dev/null || true
done
echo "Cleanup complete."
