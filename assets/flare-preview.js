/**
 * Legacy Flare (.flr) preview using @2dimensions/flare-js (CanvasKit).
 * Loaded instead of the Rive runtime when the custom editor opens a .flr file.
 */
function initializeFlarePreview(fileName, vscode) {
  const $ = (id) => document.getElementById(id);
  const canvas = $("canvas");
  const artboardSelect = $("artboardSelect");
  const animationList = $("animationList");
  const machineSelect = $("machineSelect");
  const inputList = $("inputList");
  const loadTimeoutMs = 30000;

  let flareBuffer;
  let mcpFilePath = fileName;
  let graphics;
  let actor;
  let actorInstance;
  let animationInstance;
  let selectedAnimation = "";
  let playing = false;
  let paused = false;
  let lastFrameTime = 0;
  let rafId;
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let viewMatrix = new Float32Array(6);
  let contents = { artboards: [] };

  const log = (level, message, detail) => {
    vscode.postMessage({
      type: "log",
      level,
      message,
      detail: detail ? String(detail).slice(0, 10000) : undefined,
    });
  };
  const describeError = (error) => {
    if (error instanceof Error) return error.stack || error.message;
    return String(error || "Unknown Flare runtime error.");
  };
  const copy = (text, label) => {
    if (!text) return;
    vscode.postMessage({ type: "copyText", text, label });
  };
  const option = (select, value, label = value) => {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = label;
    select.appendChild(item);
  };
  const formatTime = (seconds) => {
    const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const minutes = Math.floor(safe / 60);
    return `${minutes}:${(safe % 60).toFixed(2).padStart(5, "0")}`;
  };
  const setStatus = (message, state = "ready") => {
    const status = $("status");
    status.textContent = message;
    status.title = message;
    status.dataset.state = state;
  };
  const updateAssetName = () => {
    const heading = $("assetName");
    const label = fileName ? `${fileName} (Flare)` : "Flare preview";
    heading.textContent = label;
    heading.title = label;
  };
  updateAssetName();

  function activeArtboardMeta() {
    return contents.artboards.find((item) => item.name === artboardSelect.value);
  }

  function activeAnimation() {
    const artboard = actor?._Artboards?.find((item) => item._Name === artboardSelect.value);
    if (!artboard || !selectedAnimation) return null;
    return artboard.getAnimation(selectedAnimation);
  }

  function rebuildContentsFromActor() {
    if (!actor?._Artboards) {
      contents = { artboards: [] };
      return;
    }
    contents.artboards = actor._Artboards.map((ab) => ({
      name: ab._Name,
      animations: (ab._Animations || []).map((anim) => ({ name: anim._Name })),
      stateMachines: [],
    }));
  }

  function setViewMatrix() {
    if (!graphics || !actorInstance) return;
    const w = graphics.viewportWidth || canvas.clientWidth || 1;
    const h = graphics.viewportHeight || canvas.clientHeight || 1;
    const abW = Math.max(actorInstance.width || 1, 1);
    const abH = Math.max(actorInstance.height || 1, 1);
    const aabb = actorInstance.artboardAABB?.() || new Float32Array([0, 0, abW, abH]);
    const centerX = (aabb[0] + aabb[2]) / 2;
    const centerY = (aabb[1] + aabb[3]) / 2;
    const fit = Math.min(w / abW, h / abH) * zoom * 0.92;
    viewMatrix[0] = fit;
    viewMatrix[1] = 0;
    viewMatrix[2] = 0;
    viewMatrix[3] = fit;
    viewMatrix[4] = -centerX * fit + w / 2 + offsetX;
    viewMatrix[5] = -centerY * fit + h / 2 + offsetY;
    graphics.setView(viewMatrix);
  }

  function parseBackgroundRgba() {
    const color = $("background").value || "#202127";
    const opacity = Number($("backgroundOpacity").value) / 100;
    const r = Number.parseInt(color.slice(1, 3), 16) / 255;
    const g = Number.parseInt(color.slice(3, 5), 16) / 255;
    const b = Number.parseInt(color.slice(5, 7), 16) / 255;
    return [r, g, b, opacity];
  }

  function drawFrame() {
    if (!graphics || !actorInstance) return;
    graphics.clear(parseBackgroundRgba());
    setViewMatrix();
    actorInstance.draw(graphics);
    graphics.flush();
  }

  function scheduleFrame() {
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(onFrame);
  }

  function onFrame(timestamp) {
    if (!graphics || !actorInstance) {
      scheduleFrame();
      return;
    }
    if (!lastFrameTime) lastFrameTime = timestamp;
    const elapsed = Math.min(0.1, (timestamp - lastFrameTime) / 1000);
    lastFrameTime = timestamp;

    if (playing && !paused && animationInstance) {
      animationInstance.time = animationInstance.time + elapsed;
      animationInstance.apply(actorInstance, 1);
    }
    actorInstance.advance(elapsed);
    drawFrame();
    if (playing && !paused && animationInstance) {
      updateTimeline();
    }
    scheduleFrame();
  }

  function updateAssetSummary() {
    const artboards = contents.artboards || [];
    const animationCount = artboards.reduce((sum, item) => sum + (item.animations?.length || 0), 0);
    const stats = [
      [artboards.length, "Artboards"],
      [animationCount, "Timelines"],
      [0, "State machines"],
    ];
    if (actorInstance) {
      stats.push([
        `${Math.round(actorInstance.width || 0)} × ${Math.round(actorInstance.height || 0)}`,
        "Artboard px",
      ]);
    }
    const summary = $("assetSummary");
    const statContainer = $("assetStats");
    statContainer.replaceChildren();
    summary.hidden = false;
    summary.classList.remove("hidden");
    stats.forEach(([value, label]) => {
      const stat = document.createElement("div");
      stat.className =
        "inline-flex items-baseline gap-[5px] rounded-[5px] border border-border bg-raised px-2 py-[3px] [font-variant-numeric:tabular-nums]";
      const number = document.createElement("strong");
      number.className = "text-[11px] font-semibold";
      number.textContent = value;
      const caption = document.createElement("span");
      caption.className = "text-[9px] text-muted";
      caption.textContent = label;
      stat.append(number, caption);
      statContainer.appendChild(stat);
    });
  }

  function updateTimeline() {
    const anim = activeAnimation();
    const scrubber = $("timelineScrubber");
    if (!anim || !animationInstance) {
      $("timelineTitle").textContent = selectedAnimation || "Select a timeline";
      $("timelineDetails").textContent = "";
      scrubber.disabled = true;
      scrubber.max = "0";
      scrubber.value = "0";
      $("elapsedTime").textContent = "0:00.00";
      $("totalTime").textContent = "0:00.00";
      return;
    }
    const duration = Number(anim.duration) || 0;
    $("timelineTitle").textContent = selectedAnimation;
    $("timelineDetails").textContent = `${duration.toFixed(2)} s · Flare timeline`;
    scrubber.disabled = duration <= 0;
    scrubber.max = String(duration);
    $("totalTime").textContent = formatTime(duration);
    const time = Math.min(duration, Math.max(0, Number(animationInstance.time) || 0));
    if (document.activeElement !== scrubber) scrubber.value = String(time);
    $("elapsedTime").textContent = formatTime(time);
  }

  function renderAnimations() {
    animationList.replaceChildren();
    const animations = activeArtboardMeta()?.animations || [];
    if (animations.length) {
      animations.forEach(({ name }) => {
        const row = document.createElement("div");
        row.className = `flex min-h-7 items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] ${
          name === selectedAnimation ? "border-accent/55 bg-accent/10" : "border-transparent bg-raised"
        }`;
        const select = document.createElement("button");
        select.className =
          "min-w-0 flex-1 cursor-pointer overflow-hidden border-0 bg-transparent px-1 py-1 text-left text-ellipsis whitespace-nowrap";
        select.textContent = name;
        select.addEventListener("click", () => selectAnimation(name));
        row.append(select);
        animationList.appendChild(row);
      });
    } else {
      animationList.innerHTML =
        '<p class="text-[10px] text-muted">No timeline animations on this artboard.</p>';
    }
  }

  function renderMachines() {
    machineSelect.replaceChildren();
    option(machineSelect, "", "No state machines (Flare legacy)");
    machineSelect.disabled = true;
    inputList.innerHTML =
      '<p class="text-[10px] text-muted">State machines are not available in the legacy Flare web runtime.</p>';
  }

  function selectAnimation(name) {
    selectedAnimation = name;
    const artboard = actor?._Artboards?.find((item) => item._Name === artboardSelect.value);
    const anim = artboard?.getAnimation(name);
    animationInstance = anim ? new Flare.AnimationInstance(actorInstance, anim) : null;
    playing = Boolean(anim);
    paused = false;
    renderAnimations();
    updateTimeline();
  }

  function mountArtboard(name) {
    const artboard = actor?._Artboards?.find((item) => item._Name === name);
    if (!artboard) return;
    if (actorInstance) {
      try {
        actorInstance.dispose(graphics);
      } catch {
        /* noop */
      }
    }
    actorInstance = artboard.makeInstance();
    actorInstance.initialize(graphics);
    selectedAnimation = "";
    animationInstance = null;
    playing = false;
    paused = false;
    renderAnimations();
    renderMachines();
    updateAssetSummary();
    updateTimeline();
    graphics.setSize(canvas.clientWidth, canvas.clientHeight);
    setViewMatrix();
    drawFrame();
    $("screenshotButton").disabled = false;
    setStatus("Ready");
    vscode.postMessage({ type: "previewReady" });
  }

  function loadFlareActor() {
    setStatus("Loading Flare file…", "loading");
    const loader = new Flare.ActorLoader();
    const blob = new Blob([flareBuffer]);
    loader.load(blob, (loaded) => {
      if (!loaded || loaded.error) {
        setStatus("Could not open this Flare file. See Output for details.", "error");
        log("error", "Flare actor load failed.", loaded?.error ? String(loaded.error) : "empty actor");
        return;
      }
      actor = loaded;
      try {
        actor.initialize(graphics);
        rebuildContentsFromActor();
        artboardSelect.replaceChildren();
        actor._Artboards.forEach((ab) => option(artboardSelect, ab._Name));
        $("emptyState").hidden = actor._Artboards.length > 0;
        if (!actor._Artboards.length) {
          setStatus("No artboards found. See Output for details.", "error");
          log("error", "The Flare file loaded but contains no artboards.");
          return;
        }
        mountArtboard(actor._Artboards[0]._Name);
        const firstAnim = actor._Artboards[0]._Animations?.[0]?._Name;
        if (firstAnim) selectAnimation(firstAnim);
      } catch (error) {
        setStatus("Could not read Flare metadata. See Output for details.", "error");
        log("error", "Flare actor initialization failed.", describeError(error));
      }
    });
  }

  function startGraphics() {
    graphics = new Flare.Graphics(canvas);
    graphics.initialize(() => {
      loadFlareActor();
      lastFrameTime = 0;
      scheduleFrame();
    });
  }

  window.addEventListener("message", (event) => {
    if (event.data?.type === "getFileData") {
      const bytes = flareBuffer ? Array.from(new Uint8Array(flareBuffer)) : [];
      vscode.postMessage({ requestId: event.data.requestId, body: bytes });
      return;
    }
    if (event.data?.type === "getMcpContext") {
      vscode.postMessage({
        requestId: event.data.requestId,
        body: {
          fileName,
          artboardName: artboardSelect.value || undefined,
          selectedAnimation: selectedAnimation || undefined,
        },
      });
      return;
    }
    if (event.data?.type === "loadAsset") {
      clearTimeout(hostHandshakeTimer);
      if (!(event.data.buffer instanceof ArrayBuffer)) {
        setStatus("Could not read asset data. See Output for details.", "error");
        log("error", "The extension host sent invalid Flare file data.");
        return;
      }
      flareBuffer = event.data.buffer;
      fileName = event.data.fileName || fileName;
      mcpFilePath = event.data.mcpFilePath || fileName;
      updateAssetName();
      if (typeof Flare === "undefined") {
        setStatus("Flare runtime failed to load. See Output for details.", "error");
        log("error", "Flare.min.js is not available in the webview.");
        return;
      }
      startGraphics();
      return;
    }
    if (event.data?.type === "copyComplete") {
      $("toast").textContent = `${event.data.label || "Item"} copied`;
    }
  });

  let hostHandshakeTimer = window.setTimeout(() => {
    setStatus("Could not read asset data. See Output for details.", "error");
    log("error", "Timed out waiting for the extension host to provide the Flare file data.");
  }, loadTimeoutMs);
  vscode.postMessage({ type: "ready" });

  artboardSelect.addEventListener("change", () => mountArtboard(artboardSelect.value));
  $("playButton").addEventListener("click", () => {
    if (!selectedAnimation) return;
    playing = true;
    paused = false;
  });
  $("pauseButton").addEventListener("click", () => {
    paused = true;
  });
  $("stopButton").addEventListener("click", () => {
    playing = false;
    paused = false;
    if (animationInstance) animationInstance.reset();
    updateTimeline();
    drawFrame();
  });
  $("timelineScrubber").addEventListener("input", (event) => {
    if (!animationInstance) return;
    playing = false;
    paused = true;
    animationInstance.time = Number(event.target.value);
    animationInstance.apply(actorInstance, 1);
    drawFrame();
    updateTimeline();
  });
  $("screenshotButton").addEventListener("click", () => {
    try {
      vscode.postMessage({ type: "saveScreenshot", data: canvas.toDataURL("image/png") });
    } catch (error) {
      log("error", "Could not capture Flare preview screenshot.", describeError(error));
    }
  });
  $("background").addEventListener("input", drawFrame);
  $("backgroundOpacity").addEventListener("input", drawFrame);
  $("zoomOut").addEventListener("click", () => {
    zoom = Math.max(0.25, zoom - 0.25);
    $("zoomReset").textContent = `${Math.round(zoom * 100)}%`;
    drawFrame();
  });
  $("zoomIn").addEventListener("click", () => {
    zoom = Math.min(4, zoom + 0.25);
    $("zoomReset").textContent = `${Math.round(zoom * 100)}%`;
    drawFrame();
  });
  $("zoomReset").addEventListener("click", () => {
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    $("zoomReset").textContent = "100%";
    drawFrame();
  });
  $("copyArtboard").addEventListener("click", () => copy(artboardSelect.value, "Artboard name"));
  $("copyMcpPath").addEventListener("click", () =>
    copy(JSON.stringify({ tool: "inspect_rive_file", arguments: { filePath: mcpFilePath } }, null, 2), "MCP inspect path")
  );
  window.addEventListener("resize", () => {
    if (graphics) {
      graphics.setSize(canvas.clientWidth, canvas.clientHeight);
      drawFrame();
    }
  });
  window.addEventListener("error", (event) => {
    log("error", "Uncaught Flare webview error.", event.error?.stack || event.message);
  });
}