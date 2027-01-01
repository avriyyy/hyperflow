const root = document.documentElement,
  theme = window.__HYPERFLOW_THEME__
root.dataset.theme = theme === 'Dark' || (theme === 'System' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
const words = decodeURIComponent(location.hash.slice(1))
if (words) root.dataset.trouble = ''
addEventListener('DOMContentLoaded', () => {
  const say = document.getElementById('say'),
    again = document.getElementById('again')
  if (!words) return setTimeout(() => (say.textContent = 'Opening your workspace'), 2000)
  say.textContent = words
  again.hidden = false
  // The shell sees this address and starts the engine once more.
  again.onclick = () => (location.href = 'hyperflow://again')
})
