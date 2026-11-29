"use strict";

/**
 * Pure rendering helpers for Airwise. Everything is built with DOM calls (no HTML strings),
 * so API data can never be interpreted as markup. Works in the browser and under Node (tests).
 */
(function (root) {
  const MAX_SCALE_AQI = 400;
  const SCALE_MARKS = [0, 100, 200, 300];
  const MIN_BAR_PERCENT = 4;
  const MIN_CHART_MAX_AQI = 50;
  const DEFAULT_TIME_NOTE = "Plan outdoor activity in the lowest-AQI hours shown in the chart.";

  /** Position of an AQI value on the 0-400 scale, as a percentage clamped to 0-100. */
  function aqiToPercent(aqi) {
    return Math.min(Math.max(aqi / MAX_SCALE_AQI, 0), 1) * 100;
  }

  const hourOf = (time) => time.slice(11, 16);
  const formatPollutant = (value) => (value === null || value === undefined ? "n/a" : String(Math.round(value)));

  /**
   * @param {Document} doc
   * @returns {{renderResults: Function, renderLoading: Function, renderError: Function}}
   */
  function createRenderer(doc) {
    /** Create an element. `props.text` sets textContent; `props.style` assigns CSS properties. */
    function el(tag, props = {}, children = []) {
      const { className, text, style, ...attributes } = props;
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      if (style) Object.assign(node.style, style);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
      node.append(...children);
      return node;
    }

    function hero(data) {
      return el("div", { className: "hero" }, [
        el("div", { className: "num", text: String(data.aqi) }),
        el("div", { className: "meta" }, [
          el("div", { className: "band", text: data.band.label }),
          el("div", { className: "place", text: data.place }),
        ]),
      ]);
    }

    function scale(data) {
      const meter = el("div", {
        className: "scale", role: "meter", "aria-label": "Air quality index",
        "aria-valuemin": 0, "aria-valuemax": MAX_SCALE_AQI, "aria-valuenow": data.aqi,
        "aria-valuetext": `AQI ${data.aqi}, ${data.band.label}`,
      }, [el("div", { className: "pin", style: { left: `${aqiToPercent(data.aqi)}%` } })]);

      const marks = SCALE_MARKS.map((n) => el("span", {
        className: n === 0 ? "first" : "", text: String(n), style: n === 0 ? {} : { left: `${aqiToPercent(n)}%` },
      }));
      marks.push(el("span", { className: "last", text: `${MAX_SCALE_AQI}+` }));
      return [meter, el("div", { className: "scalelab", "aria-hidden": "true" }, marks)];
    }

    function listSection(id, title, items) {
      return el("section", { className: "box", "aria-labelledby": id }, [
        el("h2", { id, text: title }),
        el("ul", {}, items.map((item) => el("li", { text: item }))),
      ]);
    }

    function chart(hours, bestLabel) {
      const maxAqi = Math.max(...hours.map((h) => h.aqi), MIN_CHART_MAX_AQI);
      const bars = hours.map((h) => el("div", {
        className: hourOf(h.time) === bestLabel ? "bar best" : "bar",
        title: `${hourOf(h.time)}: AQI ${h.aqi}`,
        style: { height: `${Math.max((h.aqi / maxAqi) * 100, MIN_BAR_PERCENT)}%` },
      }));
      return el("div", {
        className: "chart", role: "img", "aria-label": `AQI forecast for the next 24 hours. Cleanest hour is ${bestLabel}.`,
      }, bars);
    }

    function hoursTable(hours) {
      const rows = hours.map((h) => el("tr", {}, [el("td", { text: hourOf(h.time) }), el("td", { text: String(h.aqi) })]));
      return el("details", {}, [
        el("summary", { text: "Show hourly values" }),
        el("table", {}, [
          el("caption", { className: "sr-only", text: "Forecast AQI by hour" }),
          el("thead", {}, [el("tr", {}, [el("th", { scope: "col", text: "Hour" }), el("th", { scope: "col", text: "AQI" })])]),
          el("tbody", {}, rows),
        ]),
      ]);
    }

    function pollutantRow(p) {
      const items = [`PM2.5 ${formatPollutant(p.pm2_5)}`, `PM10 ${formatPollutant(p.pm10)}`,
        `NO₂ ${formatPollutant(p.no2)}`, `O₃ ${formatPollutant(p.o3)}`, "µg/m³"];
      return el("div", { className: "pol" }, items.map((text) => el("span", { text })));
    }

    function timeSection(data, advice) {
      return el("section", { className: "box wide", "aria-labelledby": "h-time" }, [
        el("h2", { id: "h-time", text: `Best time outside: ${data.bestHour}` }),
        el("p", { className: "note", text: advice.best_time_note || DEFAULT_TIME_NOTE }),
        chart(data.hours, data.bestHour),
        el("div", { className: "chartlab", "aria-hidden": "true" }, ["Now", "+12h", "+24h"].map((text) => el("span", { text }))),
        hoursTable(data.hours),
        pollutantRow(data.pollutants),
      ]);
    }

    /** @returns {DocumentFragment} markup for one /api/air response */
    function renderResults(data) {
      const advice = data.advice;
      const isAi = advice.source === "gemini";
      const fragment = doc.createDocumentFragment();
      fragment.append(
        hero(data),
        ...scale(data),
        el("span", { className: "badge", text: isAi ? "AI-generated advice (Gemini)" : "Rule-based advice" }),
        el("h2", { className: "summary", text: advice.summary }),
        el("p", { className: "risk", text: advice.health_risk }),
        el("div", { className: "grid" }, [
          listSection("h-routines", "Low-emission routines", advice.routines),
          listSection("h-indoor", "Indoor air hacks", advice.indoor_hacks),
          timeSection(data, advice),
        ]),
      );
      return fragment;
    }

    const renderLoading = () => el("p", { text: "Fetching live air data…" });
    const renderError = (message) => el("div", { className: "err", role: "alert", text: message });

    return { renderResults, renderLoading, renderError };
  }

  const api = { createRenderer, aqiToPercent };
  root.AirwiseRender = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
