import express from 'express';
import {createApp} from './src/app.js';
import {loadConfig} from './src/config.js';

// Explicit Express entrypoint for Vercel; the factory remains independently testable.
const app=express();
app.disable('x-powered-by');
app.use(createApp({config:loadConfig()}));
export default app;
