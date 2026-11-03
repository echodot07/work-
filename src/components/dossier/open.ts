"use client";

/** Open a matter's dossier by setting `?d=<id>` without a server round-trip. */
export function openDossier(priorityId: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("d", priorityId);
  window.history.pushState(null, "", url);
}

export function closeDossier() {
  const url = new URL(window.location.href);
  url.searchParams.delete("d");
  window.history.pushState(null, "", url);
}
