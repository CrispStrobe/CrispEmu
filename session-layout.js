// SPDX-License-Identifier: MPL-2.0

const inspector = document.getElementById('inspector')
const toggles = [...document.querySelectorAll('[data-inspector]')]

export function showInspector(active) {
  inspector.hidden = !active
  for (const button of toggles) {
    const selected = button.dataset.inspector === active
    button.setAttribute('aria-expanded', String(selected))
    document.getElementById(button.dataset.inspector).hidden = !selected
  }
}

for (const button of toggles) {
  button.addEventListener('click', () => {
    showInspector(button.getAttribute('aria-expanded') === 'true' ? undefined : button.dataset.inspector)
  })
}
