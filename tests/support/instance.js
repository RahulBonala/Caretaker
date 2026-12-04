'use strict';
// One app instance in its own process, like one serverless instance. Reports its port to the parent.
const { createApp } = require('../../server/app');
const store = require('../../server/store');
store.load();
const server = createApp().listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
process.on('disconnect', () => server.close(() => process.exit(0)));
