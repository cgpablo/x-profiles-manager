/** YouTube en la app: detección de sus direcciones y estilos de las ventanas y del reproductor del panel. */

export const isYouTubeUrl = (url: string): boolean => {
  try {
    const host = new URL(url).hostname;
    return host === 'youtube.com' || host.endsWith('.youtube.com');
  } catch {
    return false;
  }
};

/** Alto de la barra que lleva arriba cada ventana de YouTube de la app (con el botón de enviar al panel lateral). */
export const YOUTUBE_BAR_HEIGHT = 30;

/** Deja sitio a la barra: la cabecera de YouTube y el contenido bajan lo que ocupa. */
export const YOUTUBE_BAR_CSS = `
  ytd-masthead, #masthead-container.ytd-app { top: ${YOUTUBE_BAR_HEIGHT}px !important; }
  #page-manager.ytd-app { margin-top: calc(var(--ytd-masthead-height, 56px) + ${YOUTUBE_BAR_HEIGHT}px) !important; }
`;

/** Vista reducida (ventana flotante y reproductor del panel): solo el reproductor, sin cabecera, columna lateral ni comentarios. */
export const YOUTUBE_COMPACT_CSS = `
  ytd-masthead, #masthead-container, #secondary, #below, #comments, ytd-mini-guide-renderer, tp-yt-app-drawer, #guide { display: none !important; }
  ytd-app { --ytd-masthead-height: 0px !important; }
  #page-manager.ytd-app { margin-top: 0 !important; }
  ytd-watch-flexy #primary { padding: 0 !important; margin: 0 !important; max-width: none !important; }
  #player-container-outer, #player-container-inner, #player, #movie_player { width: 100vw !important; height: 100vh !important; max-width: none !important; }
  html, body { overflow: hidden !important; }
`;

/** Como la vista reducida, pero dejando arriba el sitio de la barra de la ventana. */
export const YOUTUBE_COMPACT_WITH_BAR_CSS = YOUTUBE_COMPACT_CSS + `
  ytd-watch-flexy { margin-top: ${YOUTUBE_BAR_HEIGHT}px !important; }
  #player-container-outer, #player-container-inner, #player, #movie_player { height: calc(100vh - ${YOUTUBE_BAR_HEIGHT}px) !important; }
`;
