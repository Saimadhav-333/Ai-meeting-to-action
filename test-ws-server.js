// node test-ws-server.js
const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 8080 });

wss.on('connection', (ws) => {
  console.log('Client connected');
  ws.on('message', (msg) => {
    try {
      const obj = JSON.parse(msg.toString());
      if (obj.type === 'audio_chunk') {
        console.log('Chunk', obj.seq, 'mime', obj.mime, 'size(base64)', obj.data_base64.length);
      } else {
        console.log('Msg', obj);
      }
    } catch (e) {
      console.log('Non-json message length', msg.length);
    }
  });
});

console.log('WS server listening on ws://localhost:8080');
