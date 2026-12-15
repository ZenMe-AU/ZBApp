/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
const iconPaths = {
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M13 9h4M13 13h4"/>',
  usage: '<path d="M5 19V13M12 19V5M19 19V9"/>',
  diary: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M12 8h5M12 12h3"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/>',
  prompt: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  organize: '<path d="M3 6l2 2 3-4M3 13l2 2 3-4M3 20l2 2 3-4M12 6h9M12 13h9M12 20h9"/>',
  refresh: '<path d="M20.5 10A8.6 8.6 0 1 0 20 16M20.5 4v6h-6"/>',
  settings: '<path d="M10.3 2h3.4l.6 2.4 2.1.9 2.1-1.3 2.4 2.4-1.3 2.1.9 2.1 2.4.6v3.4l-2.4.6-.9 2.1 1.3 2.1-2.4 2.4-2.1-1.3-2.1.9-.6 2.4h-3.4l-.6-2.4-2.1-.9-2.1 1.3-2.4-2.4 1.3-2.1-.9-2.1-2.4-.6v-3.4l2.4-.6.9-2.1-1.3-2.1L5.5 4l2.1 1.3 2.1-.9Z" transform="translate(1.2 .39) scale(.9)"/><circle cx="12" cy="12" r="3.4"/>',
  twin: '<circle cx="8" cy="7" r="3"/><path d="M2 21v-3a6 6 0 0 1 12 0v3M16 3l5 3v5c0 4-3 6-5 7M16 8h4"/>',
  attributes: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M10 10v10M3 15h18"/>',
  preferences: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  recommendations: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  missing: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4M12 17h.01"/>',
  contexts: '<path d="m12 3 10 5-10 5L2 8 12 3Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  contacts: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-4-5"/>',
  archive: '<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v13h14V8M10 12h4"/>',
  buddy: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9H13a8.5 8.5 0 0 1 8 8v.5Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  edit: '<path d="m16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  dislike: '<path d="M17 14V3M7 14h-.5A2.5 2.5 0 0 1 4 11.2l1-6A2.5 2.5 0 0 1 7.5 3H17h2.5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H17l-3.5 6.5a1.9 1.9 0 0 1-3.5-1V14Z"/>',
};
export const icon = (name: keyof typeof iconPaths) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths[name]}</svg>`;

export const refreshButton = (scope: "buddy" | "missing") =>
  `<button type="button" class="icon-button refresh-button" data-${scope}="refresh" title="Refresh" aria-label="Refresh">${icon("refresh")}</button>`;
