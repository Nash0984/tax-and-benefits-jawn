import http from 'node:http';
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function slowEmit(event, request, response) {
  if (event === 'request' && request.url.startsWith('/api')) {
    setTimeout(() => emit.call(this, event, request, response), 200 + Math.random() * 500);
    return true;
  }
  return emit.apply(this, arguments);
};
