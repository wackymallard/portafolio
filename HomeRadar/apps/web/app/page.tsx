import { DEFAULT_BRIDGE_PORT, PROTOCOL_VERSION, personPalette, sampleHouse } from "@homeradar/core";

export default function Home() {
  const rooms = sampleHouse.floors.reduce((n, f) => n + f.rooms.length, 0);
  return (
    <main>
      <h1>HomeRadar</h1>
      <p className="muted">The web dashboard for wall tablets and browsers.</p>
      <section className="card">
        <h2>
          <span className="pulse" aria-hidden>
            ●
          </span>{" "}
          Coming next
        </h2>
        <p className="muted">
          The live map arrives here once the HomeRadar Bridge is connected to Home Assistant. Until then, try the demo
          in the mobile app.
        </p>
      </section>
      <section className="card">
        <h2>Workspace check</h2>
        <p className="muted">
          Shared core package loaded: protocol v{PROTOCOL_VERSION}, bridge port {DEFAULT_BRIDGE_PORT}, sample house with{" "}
          {sampleHouse.floors.length} floors and {rooms} rooms.
        </p>
        <div className="swatches" aria-label="Person colours">
          {personPalette.map((color) => (
            <span key={color} className="swatch" style={{ background: color }} />
          ))}
        </div>
      </section>
    </main>
  );
}
