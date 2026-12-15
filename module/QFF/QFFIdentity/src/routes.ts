const views = ["profile","preferences","attributes","goals","contacts","recommendations","missing","contexts","archive","twin","buddy", ...(import.meta.env.DEV ? ["settings"] : [])];
const tabs = ["chat","diary", ...(import.meta.env.DEV ? ["prompt"] : [])];
export function route() {
  const params = new URLSearchParams(location.search);
  const view = params.get("view") ?? "";
  const tab = params.get("tab") ?? "";
  return { id: params.get("profile"), view: views.includes(view) ? view : "preferences", tab: tabs.includes(tab) ? tab : "chat" };
}
export function navigate(id: string, view: string, tab = "chat", replace = false) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("profile", id); else url.searchParams.delete("profile");
  if (id) url.searchParams.set("view", view); else url.searchParams.delete("view");
  if (id && view === "buddy") url.searchParams.set("tab", tab); else url.searchParams.delete("tab");
  if (url.href !== location.href) history[replace ? "replaceState" : "pushState"](null, "", url);
}
