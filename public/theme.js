try {
  const theme = localStorage.getItem('superpos.theme');
  if (theme === 'graphite' || theme === 'pearl') document.documentElement.dataset.theme = theme;
} catch {
  // The stylesheet follows the system theme when storage is unavailable.
}
