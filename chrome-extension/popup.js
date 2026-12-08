// Licensed under the Apache License, Version 2.0.
const box = document.getElementById("enabled");
const state = document.getElementById("state");
const TEXT = {
  en: { off: "Off", on: "Connected to your AI tool", wait: "Waiting (start your AI tool to connect)", toggle: "Allow AI control",
    hint: 'The AI only works in tabs of the "AI" tab group. Drag a tab into it to share it.' },
  ko: { off: "꺼짐", on: "AI 도구와 연결됨", wait: "대기 중 (AI 도구를 켜면 연결됩니다)", toggle: "AI 제어 허용",
    hint: 'AI는 "AI" 탭 그룹의 탭만 조작합니다. 맡길 탭을 그 그룹에 끌어 넣으세요.' },
};
const text = TEXT[navigator.language.startsWith("ko") ? "ko" : "en"];
document.getElementById("toggle").textContent = text.toggle;
document.getElementById("hint").textContent = text.hint;

async function refresh() {
  const { enabled } = await chrome.storage.local.get({ enabled: true });
  box.checked = enabled;
  const reply = await chrome.runtime.sendMessage("state").catch(() => null);
  state.textContent = !enabled ? text.off : reply?.connected ? text.on : text.wait;
}

box.addEventListener("change", async () => {
  await chrome.storage.local.set({ enabled: box.checked });
  setTimeout(refresh, 500);
});
refresh();
setInterval(refresh, 1500);
