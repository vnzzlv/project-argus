import { useEffect, useRef, useState } from "react";
import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./App.css";
import IntroScreen from "./IntroScreen";
import VisionChat from "./VisionChat";

const API_URL = "https://project-argus-api-ndd4.onrender.com";
const REFRESH_MS = 900000;

// PLANO B DO FRONTEND: Satélites fixos caso o backend caia
const FALLBACK_SATELLITES = [
  {
    nome: "ISS (ZARYA)",
    latitude: -15.5,
    longitude: -47.2,
    altitude_km: 420.0,
  },
  {
    nome: "CSS (TIANHE)",
    latitude: 25.2,
    longitude: -50.1,
    altitude_km: 390.0,
  },
  { nome: "HUBBLE", latitude: 28.5, longitude: -80.6, altitude_km: 540.0 },
  {
    nome: "STARLINK-1007",
    latitude: 45.1,
    longitude: -120.5,
    altitude_km: 550.0,
  },
  {
    nome: "STARLINK-1008",
    latitude: -35.2,
    longitude: 150.3,
    altitude_km: 550.0,
  },
  {
    nome: "STARLINK-1012",
    latitude: 10.0,
    longitude: -10.0,
    altitude_km: 550.0,
  },
  { nome: "GPS BIIR-2", latitude: 55.0, longitude: 10.0, altitude_km: 20180.0 },
  { nome: "NOAA 19", latitude: -20.0, longitude: 80.0, altitude_km: 850.0 },
  { nome: "TERRA", latitude: 15.0, longitude: 45.0, altitude_km: 705.0 },
  { nome: "AQUA", latitude: -30.0, longitude: -60.0, altitude_km: 705.0 },
];

function corPorCompanhia(companhia) {
  if (!companhia || !companhia.icao)
    return Cesium.Color.fromCssColorString("#FFB020");
  const mapa = {
    GLO: "#FF7A00",
    TAM: "#8B1E3F",
    LAN: "#1A3A6C",
    LPE: "#1A3A6C",
    AZU: "#0055A4",
    AAL: "#B31B1B",
    DAL: "#003366",
    UAL: "#005DAA",
    RYR: "#073590",
    EZY: "#FF6600",
    BAW: "#075AAA",
    AFR: "#002157",
    DLH: "#05164D",
    UAE: "#D71920",
    QTR: "#5C0632",
    SWR: "#E30613",
  };
  return Cesium.Color.fromCssColorString(mapa[companhia.icao] || "#FFB020");
}

function infoPorSatelite(nome) {
  const n = nome.toUpperCase();
  if (n.includes("STARLINK"))
    return { empresa: "SpaceX", cor: Cesium.Color.CYAN };
  if (n.includes("ISS") || n.includes("ZARYA"))
    return { empresa: "NASA/ESA", cor: Cesium.Color.WHITE };
  if (
    n.includes("CSS") ||
    n.includes("SHENZHOU") ||
    n.includes("TIANZHOU") ||
    n.includes("TIANHE") ||
    n.includes("WENTIAN")
  )
    return { empresa: "CNSA (China)", cor: Cesium.Color.GOLD };
  if (n.includes("SOYUZ") || n.includes("PROGRESS") || n.includes("NAUKA"))
    return { empresa: "Roscosmos (Rússia)", cor: Cesium.Color.RED };
  return { empresa: "Outra", cor: Cesium.Color.CYAN };
}

function moverPosicao(lon, lat, headingDeg, distanciaKm) {
  const R = 6371;
  const brng = Cesium.Math.toRadians(headingDeg);
  const lat1 = Cesium.Math.toRadians(lat);
  const lon1 = Cesium.Math.toRadians(lon);
  const d = distanciaKm / R;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) +
      Math.cos(lat1) * Math.sin(d) * Math.cos(brng),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lon: Cesium.Math.toDegrees(lon2), lat: Cesium.Math.toDegrees(lat2) };
}

export default function App() {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const flightsDataSourceRef = useRef(null);
  const satellitesDataSourceRef = useRef(null);
  const earthquakesDataSourceRef = useRef(null);
  const flightsDataRef = useRef([]);
  const baseTimeRef = useRef(null);

  const [isSystemActive, setIsSystemActive] = useState(false);
  const [flightCount, setFlightCount] = useState(0);
  const [status, setStatus] = useState("INICIALIZANDO...");
  const [loading, setLoading] = useState(false);
  const [showSatellites, setShowSatellites] = useState(false);
  const [showEarthquakes, setShowEarthquakes] = useState(false);
  const [messages, setMessages] = useState([]);

  const stateRef = useRef({ flightCount, showSatellites, showEarthquakes });
  useEffect(() => {
    stateRef.current = { flightCount, showSatellites, showEarthquakes };
  }, [flightCount, showSatellites, showEarthquakes]);

  const filtrarVoos = (icaoCode) => {
    const dataSource = flightsDataSourceRef.current;
    if (!dataSource) return;
    dataSource.entities.values.forEach((entity) => {
      if (entity.model) {
        if (!icaoCode) entity.show = true;
        else {
          const original = flightsDataRef.current.find(
            (f) => `voo-${flightsDataRef.current.indexOf(f)}` === entity.id,
          );
          entity.show = original && original.companhia_aerea?.icao === icaoCode;
        }
      }
    });
  };

  const processarComando = async (comando) => {
    if (!comando.trim()) return;
    setMessages((prev) => [...prev, { sender: "user", text: comando }]);
    const cmd = comando.toLowerCase().trim();
    setStatus("PROCESSANDO...");

    if (cmd.includes("ativar olho de deus")) {
      setMessages((prev) => [
        ...prev,
        { sender: "vision", text: "Ativando todas as camadas, senhor." },
      ]);
      if (!showSatellites) toggleSatellites();
      if (!showEarthquakes) toggleEarthquakes();
      setStatus("ARGUS ONLINE");
      return;
    }

    try {
      const {
        flightCount: currentFlights,
        showSatellites: currentSats,
        showEarthquakes: currentQuakes,
      } = stateRef.current;
      const contexto = `Temos ${currentFlights} voos. Satélites: ${currentSats ? "ligados" : "desligados"}. Terremotos: ${currentQuakes ? "ligados" : "desligados"}.`;

      const res = await fetch(`${API_URL}/vision/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pergunta: cmd, contexto: contexto }),
      });

      if (!res.ok) throw new Error("Falha na API");
      const data = await res.json();

      if (data.resposta)
        setMessages((prev) => [
          ...prev,
          { sender: "vision", text: data.resposta },
        ]);

      if (data.acao === "FILTRAR_GOL") filtrarVoos("GLO");
      else if (data.acao === "FILTRAR_LATAM") filtrarVoos("TAM");
      else if (data.acao === "FILTRAR_AZU") filtrarVoos("AZU");
      else if (data.acao === "MOSTRAR_AVIOES") filtrarVoos(null);
      else if (data.acao === "MOSTRAR_TERREMOTOS" && !showEarthquakes)
        toggleEarthquakes();
      else if (data.acao === "MOSTRAR_SATELITES" && !showSatellites)
        toggleSatellites();

      setStatus("ARGUS ONLINE");
    } catch (error) {
      console.error(error);
      setMessages((prev) => [
        ...prev,
        {
          sender: "vision",
          text: "Desculpe, senhor. Meu núcleo neural está offline.",
        },
      ]);
      setStatus("ARGUS ONLINE");
    }
  };

  useEffect(() => {
    if (viewerRef.current) return;

    const viewer = new Cesium.Viewer(containerRef.current, {
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      skyBox: false,
      skyAtmosphere: new Cesium.SkyAtmosphere(),
    });

    viewer.scene.globe.enableLighting = true;
    viewer.scene.globe.showGroundAtmosphere = true;
    viewer.imageryLayers.addImageryProvider(
      new Cesium.UrlTemplateImageryProvider({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        credit: "© Esri",
        maximumLevel: 18,
      }),
    );
    viewer.imageryLayers.addImageryProvider(
      new Cesium.UrlTemplateImageryProvider({
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        credit: "© Esri",
        maximumLevel: 16,
      }),
    );

    viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#0B0D14");
    viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#05060A");
    viewer.cesiumWidget.creditContainer.style.display = "none";
    viewer.scene.postProcessStages.fxaa.enabled = true;
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(-50, 15, 18000000),
    });
    viewerRef.current = viewer;

    const flightsDS = new Cesium.CustomDataSource("flights");
    viewer.dataSources.add(flightsDS);
    flightsDataSourceRef.current = flightsDS;
    const satsDS = new Cesium.CustomDataSource("satellites");
    viewer.dataSources.add(satsDS);
    satellitesDataSourceRef.current = satsDS;
    const quakesDS = new Cesium.CustomDataSource("earthquakes");
    viewer.dataSources.add(quakesDS);
    earthquakesDataSourceRef.current = quakesDS;

    carregarVoos();
    const interval = setInterval(carregarVoos, REFRESH_MS);

    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((click) => {
      const picked = viewer.scene.pick(click.position);
      if (Cesium.defined(picked) && picked.id)
        viewer.flyTo(picked.id, {
          duration: 2,
          offset: new Cesium.HeadingPitchRange(
            0,
            Cesium.Math.toRadians(-40),
            80000,
          ),
        });
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    return () => {
      clearInterval(interval);
      handler.destroy();
      viewer.destroy();
    };
  }, []);

  const carregarVoos = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/flights?limit=200`);
      if (!res.ok) throw new Error("API offline");
      const data = await res.json();
      const ds = flightsDataSourceRef.current;
      if (!ds) return;

      flightsDataRef.current = data.voos.filter(
        (v) => v.latitude && v.longitude,
      );
      baseTimeRef.current = Date.now();
      ds.entities.removeAll();

      for (let i = 0; i < flightsDataRef.current.length; i++) {
        const v = flightsDataRef.current[i];
        const altVisual = 2000 + (v.altitude_m || 10000) * 0.05;
        const cor = corPorCompanhia(v.companhia_aerea);

        const pos = new Cesium.CallbackProperty(() => {
          const dist =
            ((v.velocidade_ms || 200) *
              ((Date.now() - baseTimeRef.current) / 1000)) /
            1000;
          const n = moverPosicao(v.longitude, v.latitude, v.heading || 0, dist);
          return Cesium.Cartesian3.fromDegrees(n.lon, n.lat, altVisual);
        }, false);

        const ori = new Cesium.CallbackProperty(() => {
          const p = pos.getValue();
          if (!p) return Cesium.Quaternion.IDENTITY;
          return Cesium.Transforms.headingPitchRollQuaternion(
            p,
            new Cesium.HeadingPitchRoll(
              Cesium.Math.toRadians((v.heading || 0) - 90),
              0,
              0,
            ),
          );
        }, false);

        ds.entities.add({
          id: `voo-${i}`,
          name: v.callsign,
          position: pos,
          orientation: ori,
          model: {
            uri: "https://raw.githubusercontent.com/CesiumGS/cesium/main/Apps/SampleData/models/CesiumAir/Cesium_Air.glb",
            minimumPixelSize: 32,
            maximumScale: 20000,
            color: cor,
            colorBlendMode: Cesium.ColorBlendMode.MIX,
            colorBlendAmount: 0.8,
          },
          description: `Voo ${v.callsign}`,
        });

        ds.entities.add({
          polyline: {
            positions: new Cesium.CallbackProperty(() => {
              const dist =
                ((v.velocidade_ms || 200) *
                  ((Date.now() - baseTimeRef.current) / 1000)) /
                1000;
              const at = moverPosicao(
                v.longitude,
                v.latitude,
                v.heading || 0,
                dist,
              );
              const tr = moverPosicao(
                v.longitude,
                v.latitude,
                v.heading || 0,
                Math.max(0, dist - 150),
              );
              return Cesium.Cartesian3.fromDegreesArrayHeights([
                tr.lon,
                tr.lat,
                altVisual,
                at.lon,
                at.lat,
                altVisual,
              ]);
            }, false),
            width: 2,
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: 0.3,
              color: cor.withAlpha(0.8),
            }),
          },
        });
      }
      setFlightCount(flightsDataRef.current.length);
      setStatus("ARGUS ONLINE");
    } catch (e) {
      setStatus("AGUARDANDO SINAL...");
    } finally {
      setLoading(false);
    }
  };

  const toggleSatellites = async () => {
    const ds = satellitesDataSourceRef.current;
    if (!ds) return;
    if (showSatellites) {
      ds.entities.removeAll();
      setShowSatellites(false);
      return;
    }

    setStatus("BUSCANDO SATÉLITES...");
    viewerRef.current.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(-50, 15, 25000000),
      duration: 2,
    });
    ds.entities.removeAll();

    let listaSatelites = [];

    try {
      // Tenta buscar no Backend (com timeout de 8 segundos)
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const res = await fetch(`${API_URL}/satellites?grupo=estacoes&limit=50`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) throw new Error("API falhou");
      const data = await res.json();

      if (data.satelites && data.satelites.length > 0) {
        listaSatelites = data.satelites;
      } else {
        throw new Error("Lista vazia");
      }
    } catch (e) {
      console.log(
        "Usando satélites locais (Plano B do Frontend) devido a erro no backend.",
      );
      listaSatelites = FALLBACK_SATELLITES; // <--- USA A LISTA LOCAL
    }

    // Desenha os satélites no mapa
    listaSatelites.forEach((sat) => {
      const info = infoPorSatelite(sat.nome);
      ds.entities.add({
        name: sat.nome,
        position: Cesium.Cartesian3.fromDegrees(
          sat.longitude,
          sat.latitude,
          sat.altitude_km * 1000,
        ),
        point: {
          pixelSize: 12,
          color: info.cor,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: sat.nome,
          font: "12px Inter",
          fillColor: info.cor,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -25),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    });

    setShowSatellites(true);
    setStatus("ARGUS ONLINE");
  };

  const toggleEarthquakes = async () => {
    const ds = earthquakesDataSourceRef.current;
    if (!ds) return;
    if (showEarthquakes) {
      ds.entities.removeAll();
      setShowEarthquakes(false);
      return;
    }
    try {
      setStatus("BUSCANDO TERREMOTOS...");
      viewerRef.current.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(-50, 15, 18000000),
        duration: 2,
      });
      const res = await fetch(
        `${API_URL}/earthquakes?periodo=dia&magnitude=m25&limit=100`,
      );
      const data = await res.json();
      ds.entities.removeAll();
      data.terremotos.forEach((eq) => {
        ds.entities.add({
          name: `M${eq.magnitude}`,
          position: Cesium.Cartesian3.fromDegrees(eq.longitude, eq.latitude, 0),
          point: {
            pixelSize: Math.max(10, eq.magnitude * 4),
            color: Cesium.Color.RED.withAlpha(0.6),
            outlineColor: Cesium.Color.RED,
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `M${eq.magnitude}`,
            font: "bold 12px Inter",
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -20),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
      });
      setShowEarthquakes(true);
      setStatus("ARGUS ONLINE");
    } catch (e) {
      setStatus("ERRO TERREMOTOS");
    }
  };

  return (
    <>
      <div
        style={{
          display: isSystemActive ? "none" : "block",
          position: "absolute",
          inset: 0,
          zIndex: 10000,
        }}
      >
        {!isSystemActive && (
          <IntroScreen onFinish={() => setIsSystemActive(true)} />
        )}
      </div>

      <div className="argus-root" style={{ opacity: isSystemActive ? 1 : 0 }}>
        <div ref={containerRef} className="argus-globe" />

        <div className="argus-hud">
          <div className="argus-logo">
            <span className="argus-eye">👁️</span>
            <div>
              <h1>PROJECT ARGUS</h1>
              <p className="mono">Cem olhos. Uma verdade.</p>
            </div>
          </div>
        </div>

        <div className="argus-status">
          <div className="argus-status-item">
            <span className="argus-label">STATUS</span>
            <span className="argus-value">{status}</span>
          </div>
          <div className="argus-status-item">
            <span className="argus-label">FLIGHTS</span>
            <span className="argus-value mono">{flightCount}</span>
          </div>
        </div>

        <VisionChat messages={messages} onSendMessage={processarComando} />

        <div className="argus-actions">
          <button className="argus-refresh" onClick={() => filtrarVoos(null)}>
            <span className="argus-btn-en">SHOW FLIGHTS</span>
          </button>
          <button className="argus-refresh" onClick={toggleEarthquakes}>
            <span className="argus-btn-en">
              {showEarthquakes ? "HIDE QUAKES" : "SHOW QUAKES"}
            </span>
          </button>
          <button className="argus-refresh" onClick={toggleSatellites}>
            <span className="argus-btn-en">
              {showSatellites ? "HIDE SATELLITES" : "SHOW SATELLITES"}
            </span>
          </button>
          <button
            className="argus-refresh"
            onClick={() =>
              viewerRef.current?.camera.flyTo({
                destination: Cesium.Cartesian3.fromDegrees(-50, 15, 18000000),
                duration: 2,
              })
            }
          >
            <span className="argus-btn-en">ORBITAL VIEW</span>
          </button>
          <button
            className="argus-refresh"
            onClick={carregarVoos}
            disabled={loading}
          >
            <span className="argus-btn-en">
              {loading ? "LOADING..." : "REFRESH"}
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
