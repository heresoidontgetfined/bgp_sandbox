#!/bin/sh

# Wait for config file to exist
while [ ! -f /etc/gobgp/gobgpd.conf ]; do
  sleep 0.5
done

# Start gobgpd
exec gobgpd -f /etc/gobgp/gobgpd.conf --log-level=debug
