// Tabs, copy buttons, the pipeline's stage line and the corner mark. The page reads fine without it.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches

// The red window under a tab list follows the selected tab.
function spot(list) {
  const tab = list.querySelector("[aria-selected=true]")
  if (!tab) return
  list.style.setProperty("--spot-l", `${tab.offsetLeft}px`)
  list.style.setProperty("--spot-w", `${tab.offsetWidth}px`)
}

for (const list of document.querySelectorAll("[role=tablist]")) {
  const tabs = [...list.querySelectorAll("[role=tab]")]
  const select = (tab, focus) => {
    for (const t of tabs) {
      const on = t === tab
      t.setAttribute("aria-selected", on)
      t.tabIndex = on ? 0 : -1
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on
    }
    if (focus) tab.focus()
    spot(list)
    list.dispatchEvent(new CustomEvent("tabchange", { detail: tabs.indexOf(tab), bubbles: true }))
  }
  list.addEventListener("click", (e) => {
    const tab = e.target.closest("[role=tab]")
    if (tab) { tab.dataset.user = ""; select(tab) }
  })
  list.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(document.activeElement)
    if (i < 0) return
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    select(tabs[(next + tabs.length) % tabs.length], true)
  })
  list.select = select
  list.tabs = tabs
  spot(list)
}
addEventListener("resize", () => document.querySelectorAll("[role=tablist]").forEach(spot))
document.fonts?.ready.then(() => document.querySelectorAll("[role=tablist]").forEach(spot))

// Copy the text of a command, minus the "copy" label.
for (const btn of document.querySelectorAll("[data-copy]")) {
  btn.addEventListener("click", async () => {
    const text = [...btn.querySelectorAll(".line")].map((l) => l.textContent).join("\n")
    try { await navigator.clipboard.writeText(text) } catch { return }
    const label = btn.querySelector(".copy")
    btn.dataset.copied = ""
    label.textContent = "copied"
    setTimeout(() => { delete btn.dataset.copied; label.textContent = "copy" }, 1400)
  })
}

// The pipeline: stages light up to the selected step, and while nobody has touched the tabs the
// section walks itself through plan → apply → deploy → rollback once it is on screen.
const pipe = document.querySelector("[data-pipeline]")
if (pipe) {
  const list = pipe.querySelector("[role=tablist]")
  const stages = [...pipe.querySelectorAll(".stages li")]
  const show = (n) => stages.forEach((li, i) => {
    li.toggleAttribute("data-on", i <= n)
    li.style.setProperty("--fill", i < n ? "100%" : "0%")
  })
  list.addEventListener("tabchange", (e) => show(e.detail))
  show(0)
  let timer = 0, step = 0
  const touched = () => list.tabs.some((t) => "user" in t.dataset)
  const tick = () => {
    if (touched()) return
    step = (step + 1) % list.tabs.length
    list.select(list.tabs[step])
    timer = setTimeout(tick, 3600)
  }
  if (!reduced) new IntersectionObserver(([e]) => {
    clearTimeout(timer)
    if (e.isIntersecting && !touched()) timer = setTimeout(tick, 2400)
  }, { threshold: .5 }).observe(pipe)
}

// The corner wordmark appears once the hero lockup has scrolled away.
const corner = document.querySelector(".corner")
const lockup = document.querySelector(".lockup")
if (corner && lockup) new IntersectionObserver(([e]) => corner.toggleAttribute("data-scrolled", !e.isIntersecting)).observe(lockup)
