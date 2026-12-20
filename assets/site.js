// Apply the saved palette before the first paint. Navigation also works without JS.
{
  const root = document.documentElement;
  const key = 'km-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch { /* Private browsing can block storage. */ }

  function applyTheme() {
    const dark = saved ? saved === 'dark' : system.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('.theme-switch')?.setAttribute('aria-pressed', String(dark));
    document.dispatchEvent(new Event('themechange'));
  }
  applyTheme();
  system.addEventListener('change', applyTheme);

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('.theme-switch');
    button.hidden = false;
    button.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
    button.addEventListener('click', () => {
      saved = root.dataset.theme === 'light' ? 'dark' : 'light';
      applyTheme();
      try {
        localStorage.setItem(key, saved);
      } catch { /* Keep the choice for this page. */ }
    });
  });
}
