// NiceGUI Vue wrapper for the framework-neutral `<nice-pool>` Custom Element.
//
// The wrapper owns no NicePool behavior. It creates the element, forwards an
// explicit allowlist of public element methods (called from Python through
// `Element.run_method`), and re-emits element DOM events as Vue events that
// Python receives through `Element.on`.
import "mapmanager-nicepool";

// Public `<nice-pool>` methods Python may call. Keep in sync with
// `NicePoolElement` in packages/nicepool/src/element/NicePoolElement.ts.
const ELEMENT_METHODS = [
  "setData",
  "replaceData",
  "setState",
  "getState",
  "setNicePoolPresets",
  "getNicePoolPresets",
  "applyNicePoolPreset",
  "setSelection",
  "setPrimarySelection",
  "clearSelection",
  "getSelection",
  "setTheme",
  "setControlsCollapsed",
  "setTablesCollapsed",
  "setShowPresetEditing",
];

// DOM event name -> Vue event name emitted to Python.
const ELEMENT_EVENTS = {
  "nicepool-selection-change": "selection_change",
  "nicepool-state-change": "state_change",
  "nicepool-presets-change": "presets_change",
  "nicepool-data-reset": "data_reset",
  "nicepool-data-replaced": "data_replaced",
};

function forwardMethod(name) {
  return function (...args) {
    try {
      return this.element[name](...args);
    } catch (error) {
      // Fire-and-forget calls from Python cannot observe exceptions, so report
      // them as an event instead of letting them vanish in the browser console.
      this.$emit("error", { method: name, message: String(error?.message ?? error) });
      return null;
    }
  };
}

export default {
  template: "<div></div>",
  props: {
    theme: { type: String, default: "dark" },
    controlsCollapsed: { type: Boolean, default: false },
    tablesCollapsed: { type: Boolean, default: true },
    showPresetEditing: { type: Boolean, default: true },
  },
  mounted() {
    const element = document.createElement("nice-pool");
    // Display options set before connection apply to the first render.
    element.setTheme(this.theme);
    element.setControlsCollapsed(this.controlsCollapsed);
    element.setTablesCollapsed(this.tablesCollapsed);
    element.setShowPresetEditing(this.showPresetEditing);
    this.listeners = Object.entries(ELEMENT_EVENTS).map(([domEvent, vueEvent]) => {
      const listener = (event) => this.$emit(vueEvent, event.detail ?? null);
      element.addEventListener(domEvent, listener);
      return [domEvent, listener];
    });
    this.element = element;
    this.$el.appendChild(element);
    // Python buffers calls until this event, because run_method on an
    // unmounted component is silently dropped by NiceGUI.
    this.$emit("ready");
  },
  unmounted() {
    for (const [domEvent, listener] of this.listeners ?? []) {
      this.element?.removeEventListener(domEvent, listener);
    }
    this.element?.remove();
    this.element = null;
  },
  methods: Object.fromEntries(ELEMENT_METHODS.map((name) => [name, forwardMethod(name)])),
};
