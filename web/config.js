window.DRONEINTELLIGENCE_SUPABASE = {"url":"https://whwdofboesjxahivthgz.supabase.co","publishableKey":"sb_publishable_pPVA1fibScez3brbSGH22Q_C5NRvYOd"};
// Empty = same-origin API. Set a backend URL when the API is hosted separately.
window.DRONEINTELLIGENCE_API_BASE = "";


// Configure this with the URL and publishable key of the workspace project.
// window.DRONEINTELLIGENCE_SUPABASE = { url: "...", publishableKey: "sb_publishable_..." };

if (window.DRONEINTELLIGENCE_SUPABASE?.url && window.DRONEINTELLIGENCE_SUPABASE?.publishableKey) {
  const workspaceUrl = new URL("app/espacio.html", document.currentScript.src);
  document.addEventListener("DOMContentLoaded", () => {
    const header = document.querySelector("#app > header");
    if (!header) return;
    const link = document.createElement("a");
    link.href = workspaceUrl.href;
    link.textContent = "Espacios privados";
    header.append(link);
  });
}
