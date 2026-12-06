/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { AGENTS, KINDS } from "./viewer-data.mjs";

export const profileKind = (name: string, agents = AGENTS) => (agents.includes(name) ? "Agent" : "Human");

export function renderProfileCards({ activeProfile, container, events, onSelect, participants, agentOids, agents, configured = false, error = "", retry = () => {} }) {
  if (error || !agents.length) {
    const message = document.createElement("p");
    message.setAttribute("role", error ? "alert" : "status");
    message.textContent = error || "Loading identities…";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Retry identities";
    button.addEventListener("click", retry);
    container.replaceChildren(message, ...(error ? [button] : []));
    return;
  }
  const latestProfile = [...events].reverse().find((event) => event.agent)?.agent;
  const cards = agents.map(({ identityId: name, displayName, location }, index) => {
    const latest = events.filter((event) => event.agent === name).at(-1);
    const card = document.createElement("button");
    card.type = "button";
    card.className = `agent-card slot-${["mike", "bella", "ian", "eric"][index]}`;
    card.dataset.agent = name;
    card.setAttribute("aria-label", `${displayName}, Agent (${name})`);
    card.setAttribute("aria-pressed", String(name === activeProfile));
    card.classList.toggle("is-online", configured || participants.has(name));
    card.classList.toggle("is-active", name === latestProfile);
    card.classList.toggle("is-selected", name === activeProfile);
    card.innerHTML = '<span class="sprite" aria-hidden="true"><span class="sprite-shadow"></span><span class="sprite-leg left"></span><span class="sprite-leg right"></span><span class="sprite-body"></span><span class="sprite-head"></span><span class="sprite-hair"></span><span class="sprite-eye left"></span><span class="sprite-eye right"></span></span><span class="agent-info"><span class="agent-title"><strong></strong><span></span></span><span class="agent-state"></span><span class="agent-profile"></span></span>';
    card.querySelector("strong").textContent = displayName;
    card.querySelector(".agent-title span").textContent = `${location ? `${location} · ` : ""}Agent`;
    card.querySelector(".agent-state").textContent = configured ? "Ready" : participants.has(name) ? (latest ? KINDS[latest.kind][1] : "Ready") : "Offline";
    card.querySelector(".agent-profile").textContent = `${agentOids[name] ?? "—"}`;
    card.addEventListener("click", () => onSelect(name));
    return card;
  });
  container.replaceChildren(...cards);
}
