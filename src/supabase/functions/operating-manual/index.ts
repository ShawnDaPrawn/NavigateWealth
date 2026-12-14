import '../server/console-override.ts';
import { createManualApp } from './app.ts';

Deno.serve(createManualApp().fetch);
