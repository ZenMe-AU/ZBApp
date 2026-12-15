import { AllCommunityModule, ModuleRegistry, themeQuartz } from "ag-grid-community";

ModuleRegistry.registerModules([AllCommunityModule]);
export const identityGridTheme = themeQuartz.withParams({ accentColor: "#116e63", fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif", fontSize: 13, spacing: 6, borderColor: "#dbe4e1" });
