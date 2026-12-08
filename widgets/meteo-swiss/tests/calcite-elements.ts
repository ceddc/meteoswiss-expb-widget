// The host React wrappers look up component properties on the element prototype.
// Browser checks exercise the real Calcite elements and their shadow DOM.
export function registerCalciteTestElements() {
  class TestElement extends HTMLElement {
    private currentValue = '';
    private currentChecked = false;
    get value() { return this.currentValue; }
    set value(value: string) { this.currentValue = value; }
    get checked() { return this.currentChecked; }
    set checked(value: boolean) { this.currentChecked = value; }
  }
  for (const name of ['calcite-segmented-control', 'calcite-segmented-control-item', 'calcite-label', 'calcite-switch', 'calcite-icon']) {
    if (!customElements.get(name)) customElements.define(name, class extends TestElement {});
  }
}
