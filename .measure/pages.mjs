import http from 'node:http'; import { appendFileSync } from 'node:fs';
const emit = http.Server.prototype.emit; const file = process.env.PAGE_LOG;
if (file) http.Server.prototype.emit = function (event, request, ...rest) { if (event === 'request') appendFileSync(file, `${request.url.split('?')[0]}\n`); return emit.call(this, event, request, ...rest); };
