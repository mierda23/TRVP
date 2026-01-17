const $ = (id) => document.getElementById(id);

const state = {
  destinations: [],
  vehicles: [],
  trips: [],
  selectedTripId: null,
  cargos: []
};

function setMsg(el, text, type = "") {
  el.textContent = text || "";
  el.className = "msg" + (type ? ` ${type}` : "");
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error || `HTTP ${res.status}`;
    const details = data?.details ? `\n${JSON.stringify(data.details)}` : "";
    throw new Error(msg + details);
  }
  return data;
}

function option(text, value) {
  const o = document.createElement("option");
  o.value = value;
  o.textContent = text;
  return o;
}

function tripLabel(t) {
  return `${t.destination_name} — ${t.vehicle_name} (${t.vehicle_type}), свободно: ${t.free_cells}`;
}

async function loadDictionaries() {
  state.destinations = await api("/api/destinations");
  state.vehicles = await api("/api/vehicles");

  $("tripDestination").innerHTML = "";
  state.destinations.forEach(d => $("tripDestination").appendChild(option(d.name, d.id)));

  $("tripVehicle").innerHTML = "";
  state.vehicles.forEach(v => $("tripVehicle").appendChild(option(`${v.name} (${v.type})`, v.id)));
}

async function loadTrips() {
  state.trips = await api("/api/trips");
  renderTrips();
  renderTransferSelectors();
}

function renderTrips() {
  const tb = $("tripsTable").querySelector("tbody");
  tb.innerHTML = "";

  state.trips.forEach(t => {
    const tr = document.createElement("tr");
    tr.dataset.tripId = t.id;

    tr.innerHTML = `
      <td><code>${t.id}</code></td>
      <td>${t.destination_name}</td>
      <td>${t.vehicle_name} (${t.vehicle_type})</td>
      <td>${t.capacity_cells}</td>
      <td>${t.used_cells}</td>
      <td>${t.free_cells}</td>
      <td class="actions">
        <button data-act="edit">Ред.</button>
        <button data-act="del" class="ghost">Удал.</button>
      </td>
    `;

    tr.addEventListener("click", async (e) => {
      const act = e.target?.dataset?.act;
      if (act === "edit") return editTrip(t.id);
      if (act === "del") return deleteTrip(t.id);

      // click row -> select trip
      await selectTrip(t.id);
    });

    // highlight selected
    if (t.id === state.selectedTripId) tr.style.outline = "2px solid #d8dbff";

    tb.appendChild(tr);
  });
}

async function selectTrip(tripId) {
  state.selectedTripId = tripId;
  const trip = state.trips.find(t => t.id === tripId);
  $("selectedTripPill").textContent = trip ? `Выбран: ${tripLabel(trip)}` : "Рейс не выбран";
  await loadCargos(tripId);
  renderTrips();
  renderTransferSelectors();
}

function resetTripForm() {
  $("tripId").value = "";
  $("tripSaveBtn").textContent = "Сохранить рейс";
  setMsg($("tripFormMsg"), "");
}

async function editTrip(tripId) {
  const t = state.trips.find(x => x.id === tripId);
  if (!t) return;

  $("tripId").value = t.id;
  $("tripDestination").value = t.destination_id;
  $("tripVehicle").value = t.vehicle_id;
  $("tripSaveBtn").textContent = "Обновить рейс";
  setMsg($("tripFormMsg"), `Редактирование рейса ${t.id}`, "ok");
}

async function deleteTrip(tripId) {
  if (!confirm("Удалить рейс? Все грузы внутри тоже удалятся.")) return;
  try {
    await api(`/api/trips/${tripId}`, { method: "DELETE" });
    if (state.selectedTripId === tripId) {
      state.selectedTripId = null;
      state.cargos = [];
      renderCargos();
      $("selectedTripPill").textContent = "Рейс не выбран";
    }
    await loadTrips();
    setMsg($("tripFormMsg"), "Рейс удалён", "ok");
  } catch (e) {
    setMsg($("tripFormMsg"), e.message, "err");
  }
}

async function submitTripForm(e) {
  e.preventDefault();
  const id = $("tripId").value.trim();
  const destination_id = $("tripDestination").value;
  const vehicle_id = $("tripVehicle").value;

  try {
    if (!id) {
      const created = await api("/api/trips", {
        method: "POST",
        body: JSON.stringify({ destination_id, vehicle_id })
      });
      await loadTrips();
      await selectTrip(created.id);
      resetTripForm();
      setMsg($("tripFormMsg"), "Рейс создан", "ok");
    } else {
      await api(`/api/trips/${id}`, {
        method: "PUT",
        body: JSON.stringify({ destination_id, vehicle_id })
      });
      await loadTrips();
      await selectTrip(id);
      resetTripForm();
      setMsg($("tripFormMsg"), "Рейс обновлён", "ok");
    }
  } catch (e2) {
    setMsg($("tripFormMsg"), e2.message, "err");
  }
}

/** cargos */
async function loadCargos(tripId) {
  state.cargos = await api(`/api/trips/${tripId}/cargos`);
  renderCargos();
  renderTransferSelectors();
}

function renderCargos() {
  const tb = $("cargosTable").querySelector("tbody");
  tb.innerHTML = "";

  state.cargos.forEach(c => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><code>${c.id}</code></td>
      <td>${c.name}</td>
      <td>${c.size_cells}</td>
      <td class="actions">
        <button data-act="edit">Ред.</button>
        <button data-act="del" class="ghost">Удал.</button>
      </td>
    `;
    tr.addEventListener("click", (e) => {
      const act = e.target?.dataset?.act;
      if (act === "edit") return editCargo(c.id);
      if (act === "del") return deleteCargo(c.id);
    });
    tb.appendChild(tr);
  });

  // transfer cargo select
  $("transferCargoSelect").innerHTML = "";
  state.cargos.forEach(c => $("transferCargoSelect").appendChild(option(`${c.name} (${c.size_cells})`, c.id)));
}

function resetCargoForm() {
  $("cargoId").value = "";
  $("cargoName").value = "";
  $("cargoSize").value = "";
  $("cargoSaveBtn").textContent = "Сохранить груз";
  setMsg($("cargoFormMsg"), "");
}

function editCargo(cargoId) {
  const c = state.cargos.find(x => x.id === cargoId);
  if (!c) return;
  $("cargoId").value = c.id;
  $("cargoName").value = c.name;
  $("cargoSize").value = c.size_cells;
  $("cargoSaveBtn").textContent = "Обновить груз";
  setMsg($("cargoFormMsg"), `Редактирование груза ${c.id}`, "ok");
}

async function deleteCargo(cargoId) {
  if (!confirm("Удалить груз?")) return;
  try {
    await api(`/api/cargos/${cargoId}`, { method: "DELETE" });
    await loadTrips(); // пересчитать used/free
    if (state.selectedTripId) await loadCargos(state.selectedTripId);
    setMsg($("cargoFormMsg"), "Груз удалён", "ok");
  } catch (e) {
    setMsg($("cargoFormMsg"), e.message, "err");
  }
}

async function submitCargoForm(e) {
  e.preventDefault();
  if (!state.selectedTripId) {
    return setMsg($("cargoFormMsg"), "Сначала выберите рейс (клик по строке рейса).", "err");
  }

  const cargoId = $("cargoId").value.trim();
  const name = $("cargoName").value.trim();
  const size_cells = Number($("cargoSize").value);

  try {
    if (!cargoId) {
      await api(`/api/trips/${state.selectedTripId}/cargos`, {
        method: "POST",
        body: JSON.stringify({ name, size_cells })
      });
      await loadTrips();
      await loadCargos(state.selectedTripId);
      resetCargoForm();
      setMsg($("cargoFormMsg"), "Груз добавлен", "ok");
    } else {
      await api(`/api/cargos/${cargoId}`, {
        method: "PUT",
        body: JSON.stringify({ name, size_cells })
      });
      await loadTrips();
      await loadCargos(state.selectedTripId);
      resetCargoForm();
      setMsg($("cargoFormMsg"), "Груз обновлён", "ok");
    }
  } catch (e2) {
    setMsg($("cargoFormMsg"), e2.message, "err");
  }
}

/** transfer */
function renderTransferSelectors() {
  const target = $("transferTargetTripSelect");
  target.innerHTML = "";

  const fromTrip = state.trips.find(t => t.id === state.selectedTripId);
  const destinationFilter = fromTrip?.destination_id;

  const candidates = state.trips
    .filter(t => t.id !== state.selectedTripId)
    .filter(t => !destinationFilter || t.destination_id === destinationFilter);

  if (candidates.length === 0) {
    target.appendChild(option("Нет подходящих рейсов", ""));
  } else {
    candidates.forEach(t => target.appendChild(option(tripLabel(t), t.id)));
  }
}

async function doTransfer(e) {
  e.preventDefault();
  setMsg($("transferMsg"), "");

  const cargoId = $("transferCargoSelect").value;
  const targetTripId = $("transferTargetTripSelect").value;

  if (!state.selectedTripId) return setMsg($("transferMsg"), "Выберите исходный рейс.", "err");
  if (!cargoId) return setMsg($("transferMsg"), "Выберите груз.", "err");
  if (!targetTripId) return setMsg($("transferMsg"), "Выберите целевой рейс.", "err");

  try {
    await api(`/api/cargos/${cargoId}/transfer`, {
      method: "POST",
      body: JSON.stringify({ target_trip_id: targetTripId })
    });

    await loadTrips();
    await loadCargos(state.selectedTripId);
    setMsg($("transferMsg"), "Перенос выполнен", "ok");
  } catch (e2) {
    setMsg($("transferMsg"), e2.message, "err");
  }
}

/** init */
document.addEventListener("DOMContentLoaded", async () => {
  $("tripForm").addEventListener("submit", submitTripForm);
  $("tripCancelBtn").addEventListener("click", resetTripForm);
  $("btnReloadTrips").addEventListener("click", loadTrips);

  $("cargoForm").addEventListener("submit", submitCargoForm);
  $("cargoCancelBtn").addEventListener("click", resetCargoForm);

  $("transferBtn").addEventListener("click", doTransfer);

  await loadDictionaries();
  await loadTrips();
  resetTripForm();
  resetCargoForm();
});
