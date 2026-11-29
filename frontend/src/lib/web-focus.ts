import { Platform } from 'react-native';
import { theme } from '../theme/theme';

/**
 * Browsers draw a black focus box around a tab / button after a mouse click or tap.
 * Hide it for pointer focus, keep a visible brand-coloured ring for keyboard users (:focus-visible).
 * Web only; called once from the root layout (not during static rendering, where there is no document).
 */
export function installWebFocusStyle() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('app-focus-style')) return;
  const style = document.createElement('style');
  style.id = 'app-focus-style';
  style.textContent = `
    :focus:not(:focus-visible) { outline: none !important; }
    :focus-visible { outline: 2px solid ${theme.colors.primary} !important; outline-offset: 2px; border-radius: 8px; }
  `;
  document.head.appendChild(style);
}
