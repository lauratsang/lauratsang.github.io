(() => {
  const get = id => document.getElementById("mbta-" + id);
  const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const signed = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, signDisplay: "always" });
  const lineColors = {
    "Blue Line": "#003DA5",
    "Green Line": "#00843D",
    "Orange Line": "#ED8B00",
    "Red Line": "#DA291C",
    "Silver Line": "#7C878E"
  };
  const volumeScale = { title: "Mean daily entries", maximum: 90000 };
  const metrics = {
    change: {
      field: "change_per_day",
      title: "Size of daily change",
      note: "Thicker lines show larger gains or losses",
      maximum: 18000
    },
    2022: { ...volumeScale, field: "mean_2022", note: "July 5–August 31, 2022" },
    2023: { ...volumeScale, field: "mean_2023", note: "July 5–August 31, 2023" }
  };
  const assetUrl = new URL("data.json", document.currentScript.src);
  const metricButtons = [...document.querySelectorAll("[data-metric]")];
  const routeLayers = new Map();
  const routeOutlines = new Map();
  const lineButtons = new Map();
  let selected = "Blue Line";
  let metric = "change";

  function lineWidth(value, maximum) {
    return 3.5 + 6.5 * Math.min(Math.abs(value) / maximum, 1);
  }

  function updateView(lines) {
    const scale = metrics[metric];
    get("legend-title").textContent = scale.title;
    get("legend-note").textContent = scale.note;
    get("legend-scale").replaceChildren(...[0, scale.maximum / 2, scale.maximum].map(value => {
      const sample = document.createElement("span");
      const stroke = document.createElement("i");
      stroke.style.height = lineWidth(value, scale.maximum) + "px";
      stroke.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = value === 0 ? "0" : value / 1000 + "k";
      sample.append(stroke, label);
      return sample;
    }));
    metricButtons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.metric === metric)));

    for (const line of lines) {
      const value = line[scale.field];
      const chosen = line.line === selected;
      const layer = routeLayers.get(line.line);
      const { button, amount } = lineButtons.get(line.line);
      button.setAttribute("aria-pressed", String(chosen));
      amount.textContent = (metric === "change" ? signed : integer).format(value);
      if (layer) {
        const width = lineWidth(value, scale.maximum);
        layer.setStyle({ color: lineColors[line.line], weight: width });
        routeOutlines.get(line.line).setStyle({
          weight: width + (chosen ? 5 : 3),
          color: chosen ? "#244649" : "#fff",
          opacity: chosen ? 0.38 : 0.96
        });
        const tooltip = document.createElement("span");
        tooltip.textContent = line.line + " · " + amount.textContent + " entries/day";
        layer.setTooltipContent(tooltip);
        if (chosen) layer.bringToFront();
      }
    }

    const line = lines.find(item => item.line === selected);
    get("detail-line").textContent = line.line;
    get("detail-delta").textContent = signed.format(line.change_per_day);
    get("detail-2022").textContent = integer.format(line.mean_2022);
    get("detail-2023").textContent = integer.format(line.mean_2023);
    get("detail-ci").textContent = signed.format(line.ci95_lower) + " to " + signed.format(line.ci95_upper);
    get("detail-p").textContent = line.p_holm < 0.001 ? "< 0.001" : line.p_holm.toFixed(3);
  }

  function mountMap(data, selectLine) {
    const map = L.map(get("map"), {
      scrollWheelZoom: false,
      zoomSnap: 0.25,
      minZoom: 9,
      maxZoom: 18
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    L.geoJSON(data.routes, {
      interactive: false,
      style: { color: "#fff", weight: 8, opacity: 0.94 },
      onEachFeature(feature, layer) {
        routeOutlines.set(feature.properties.line, layer);
      }
    }).addTo(map);
    const routes = L.geoJSON(data.routes, {
      style: feature => ({ color: lineColors[feature.properties.line], weight: 5 }),
      onEachFeature(feature, layer) {
        const line = feature.properties.line;
        routeLayers.set(line, layer);
        layer.bindTooltip(line, { sticky: true });
        layer.on("click", () => selectLine(line));
      }
    }).addTo(map);

    map.createPane("mbta-tunnel");
    map.getPane("mbta-tunnel").style.zIndex = "440";
    L.geoJSON(data.tunnel, {
      pane: "mbta-tunnel", interactive: false,
      style: { color: "#fff", weight: 8, opacity: 0.97 }
    }).addTo(map);
    const tunnel = L.geoJSON(data.tunnel, {
      pane: "mbta-tunnel",
      style: { color: "#4c344f", weight: 4.5, opacity: 1 }
    }).bindTooltip("Sumner Tunnel", { sticky: true }).addTo(map);

    const stationRenderer = L.canvas({ padding: 0.45 });
    const stations = L.geoJSON(data.stations, {
      pointToLayer(feature, latlng) {
        const name = document.createElement("span");
        name.textContent = feature.properties.STATION;
        return L.circleMarker(latlng, {
          renderer: stationRenderer, radius: 3.1,
          color: "#365961", weight: 1, fillColor: "#fff", fillOpacity: 1
        }).bindTooltip(name, { className: "mbta-station-tip" });
      }
    });

    const reset = () => {
      tunnel.closeTooltip();
      map.fitBounds(routes.getBounds(), { padding: [26, 24], animate: false });
    };
    get("reset").addEventListener("click", reset);
    get("tunnel").addEventListener("click", () => {
      map.fitBounds(tunnel.getBounds(), { padding: [50, 44], maxZoom: 15, animate: false });
      tunnel.openTooltip();
    });
    const stationToggle = get("stations");
    const toggleStations = () => {
      if (stationToggle.checked) stations.addTo(map);
      else stations.remove();
    };
    stationToggle.addEventListener("change", toggleStations);
    toggleStations();
    reset();
    get("map").querySelector(".mbta-map-status").remove();
  }

  async function start() {
    const response = await fetch(assetUrl);
    if (!response.ok) throw new Error("The map data is unavailable.");
    const data = await response.json();
    const lines = data.routes.features.map(route => route.properties);
    const selectLine = name => {
      selected = name;
      updateView(lines);
    };
    for (const line of lines) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-label", line.line);
      const name = document.createElement("span");
      name.className = "mbta-line-name";
      name.textContent = line.line;
      name.style.setProperty("--line-colour", lineColors[line.line]);
      const amount = document.createElement("span");
      amount.className = "mbta-line-value";
      amount.id = "mbta-value-" + line.line.split(" ")[0].toLowerCase();
      button.setAttribute("aria-describedby", amount.id);
      button.append(name, amount);
      button.addEventListener("click", () => selectLine(line.line));
      get("line-list").append(button);
      lineButtons.set(line.line, { button, amount });
    }
    metricButtons.forEach(button => button.addEventListener("click", () => {
      metric = button.dataset.metric;
      updateView(lines);
    }));

    try {
      mountMap(data, selectLine);
    } catch (error) {
      get("map").querySelector(".mbta-map-status").textContent = "The map could not load. You can still explore the line results.";
      get("map-actions").hidden = true;
      console.error(error);
    }
    updateView(lines);
    get("controls").hidden = false;
    get("legend").hidden = false;
    get("detail").hidden = false;
  }

  start().catch(error => {
    get("map").querySelector(".mbta-map-status").textContent = "The map data could not load. Refresh the page to try again.";
    console.error(error);
  });
})();
