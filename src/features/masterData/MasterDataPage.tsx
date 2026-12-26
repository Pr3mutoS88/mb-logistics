import { useState } from "react";
import { ItemsSection } from "./ItemsSection";
import { LocationsSection } from "./LocationsSection";

/** Stammdaten: Artikel und Lagerplätze als zwei Unterbereiche (beide bleiben eingehängt). */
export function MasterDataPage() {
  const [section, setSection] = useState<"items" | "locations">("items");
  return (
    <>
      <div hidden={section !== "items"}>
        <ItemsSection onShowLocations={() => setSection("locations")} />
      </div>
      <div hidden={section !== "locations"}>
        <LocationsSection onShowItems={() => setSection("items")} />
      </div>
    </>
  );
}
