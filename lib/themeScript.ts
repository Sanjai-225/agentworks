// Server-safe (no React imports): used by the root layout, which is a Server Component.

export const THEME_STORAGE_KEY = 'agentworks_theme';

/**
 * Runs inline in <head> before first paint to apply the user's saved light/dark preference
 * without flashing the wrong theme. Defaults cleanly to light.
 */
export const THEME_INIT_SCRIPT = `(function(){var t='light';try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');if(s==='dark'||s==='light')t=s;}catch(e){}var d=document.documentElement;d.setAttribute('data-theme',t);d.style.colorScheme=t;})();`;
