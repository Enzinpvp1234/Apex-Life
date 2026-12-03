const weatherViews = new WeakMap();

function weatherPlaceLabel(place) {
  return [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(", ");
}

function weatherDescription(code) {
  if (code === 0) return "Céu limpo";
  if (code >= 1 && code <= 3) return "Nublado";
  if (code === 45 || code === 48) return "Neblina";
  if (code >= 51 && code <= 57) return "Garoa";
  if (code >= 61 && code <= 67) return "Chuva";
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return "Neve";
  if (code >= 80 && code <= 82) return "Pancadas de chuva";
  if (code >= 95) return "Trovoadas";
  return "Condição indisponível";
}

function weatherNumber(value, suffix) {
  return Number.isFinite(value) ? Math.round(value) + suffix : "—";
}

async function weatherRequest(endpoint, parameters) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(endpoint + "?" + new URLSearchParams(parameters), {signal: controller.signal});
    if (!response.ok) throw new Error("Serviço indisponível");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function validWeatherPlace(place) {
  return place && typeof place.name === "string" &&
    Number.isFinite(place.latitude) && Number.isFinite(place.longitude) &&
    Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
}

function renderWeather(item, root) {
  const data = item.data;
  let view = weatherViews.get(item);
  if (!view) {
    view = {query: "", results: [], pending: false, error: ""};
    weatherViews.set(item, view);
  }
  view.root = root;
  const place = data.place;
  const forecast = data.forecast;
  root.innerHTML = `<form class="weather-form">
    ${inputField("city", "Buscar cidade", view.query, {required: true, max: 120, placeholder: "Ex.: Recife"})}
    <button class="outline-button" type="submit" ${view.pending ? "disabled" : ""}>Buscar</button></form>
    ${view.pending ? '<p class="module-empty" role="status">Consultando…</p>' : ""}
    ${view.error ? `<p class="form-error" role="status">${E(view.error)}</p>` : ""}
    ${view.results.length ? `<div class="weather-results" aria-label="Cidades encontradas">${view.results.map((result, index) =>
      `<button type="button" class="outline-button" data-place="${index}" ${view.pending ? "disabled" : ""}>
        ${E(weatherPlaceLabel(result))}</button>`).join("")}</div>` : ""}
    ${place ? `<div class="module-toolbar"><strong>${E(weatherPlaceLabel(place))}</strong>
      <button type="button" class="outline-button" data-refresh ${view.pending ? "disabled" : ""}>Atualizar</button></div>` : ""}
    ${forecast ? weatherForecastHTML(forecast) : ""}
    <small class="weather-source">Dados de <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a></small>`;

  const redraw = () => { if (view.root.isConnected) renderWeather(item, view.root); };
  async function run(operation) {
    if (view.pending) return;
    view.pending = true;
    view.error = "";
    redraw();
    try {
      await operation();
    } catch {
      view.error = "O serviço de clima está indisponível. Verifique a conexão e tente novamente.";
    } finally {
      view.pending = false;
      redraw();
    }
  }

  $("form", root).onsubmit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    view.query = new FormData(form).get("city").trim();
    view.results = [];
    if (view.query.length < 2) {
      view.error = "Digite pelo menos duas letras do nome da cidade.";
      redraw();
      return;
    }
    run(async () => {
      const result = await weatherRequest("https://geocoding-api.open-meteo.com/v1/search",
        {name: view.query, count: 6, language: "pt", format: "json"});
      view.results = Array.isArray(result.results) ? result.results.filter(validWeatherPlace) : [];
      if (!view.results.length) view.error = "Nenhuma cidade encontrada. Confira o nome e tente novamente.";
    });
  };

  async function loadForecast(location) {
    const result = await weatherRequest("https://api.open-meteo.com/v1/forecast", {
      latitude: location.latitude,
      longitude: location.longitude,
      current: "temperature_2m,apparent_temperature,weather_code",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
      timezone: "auto",
      forecast_days: 5
    });
    if (!result.current || !Array.isArray(result.daily?.time)) throw new Error("Previsão inválida");
    const {name, admin1, country, latitude, longitude} = location;
    data.place = {name, admin1, country, latitude, longitude};
    data.forecast = {
      updated: Date.now(),
      temperature: result.current.temperature_2m,
      apparent: result.current.apparent_temperature,
      code: result.current.weather_code,
      days: result.daily.time.map((date, index) => ({
        date,
        code: result.daily.weather_code?.[index],
        min: result.daily.temperature_2m_min?.[index],
        max: result.daily.temperature_2m_max?.[index],
        rain: result.daily.precipitation_probability_max?.[index]
      }))
    };
    view.results = [];
    if (liveModuleItems.get(view.root) === item && state.workspaces.some(workspace => workspace.items.includes(item))) saveState();
  }

  $$("[data-place]", root).forEach(button => {
    button.onclick = () => run(() => loadForecast(view.results[Number(button.dataset.place)]));
  });
  const refresh = $("[data-refresh]", root);
  if (refresh) refresh.onclick = () => run(() => loadForecast(place));
}

function weatherForecastHTML(forecast) {
  const updated = new Date(forecast.updated);
  const time = Number.isFinite(forecast.updated) && Number.isFinite(updated.getTime()) ? updated.toLocaleString("pt-BR") : "";
  return `<div class="weather-now"><strong class="big">${weatherNumber(forecast.temperature, " °C")}</strong>
      <small>${weatherDescription(forecast.code)} · Sensação de ${weatherNumber(forecast.apparent, " °C")}</small></div>
    <ul class="weather-days">${forecast.days.map(day => `<li>
      <span>${E(formatDate(day.date, {weekday: "short", day: "numeric", month: "numeric"}))}</span>
      <span>${weatherDescription(day.code)}</span>
      <strong>${weatherNumber(day.min, "°")} / ${weatherNumber(day.max, "°")}</strong>
      <small>Chuva ${weatherNumber(day.rain, "%")}</small></li>`).join("")}</ul>
    ${time ? `<small class="weather-source">Atualizado em ${E(time)}</small>` : ""}`;
}

