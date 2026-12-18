/**
 * NiceGUI ES-module entry for NicePool.
 *
 * Importing this module registers the framework-neutral `<nice-pool>` Custom
 * Element. The NiceGUI Vue wrapper (`nicepool.js`) imports it by its registered
 * ESM name and drives the element only through its public methods and events.
 */
import { registerNicePoolElement } from '@mapmanager/nicepool'

registerNicePoolElement()
