const clients = new Set();

export function addSseClient(res, userId = null) {
  const client = { res, userId };
  clients.add(client);
  return () => {
    clients.delete(client);
  };
}

export function broadcastEvent(event, data, targetUserId = null) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    if (targetUserId !== null && client.userId !== targetUserId) {
      continue;
    }
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}
