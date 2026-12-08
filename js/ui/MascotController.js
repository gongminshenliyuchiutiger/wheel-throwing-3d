/**
 * WheelThrowing3D - 左下角吉祥物自由拖曳移動控制器
 * 支援滑鼠與觸控螢幕拖曳至畫面任意位置，並確保不超出視窗邊界
 */

export class MascotController {
  constructor(element) {
    this.el = element;
    if (!this.el) return;

    this.isDragging = false;
    this.offsetX = 0;
    this.offsetY = 0;
    this.hasCustomPos = false;

    this._bindEvents();
  }

  _bindEvents() {
    this.el.addEventListener("pointerdown", (e) => this._onPointerDown(e));
    window.addEventListener("pointermove", (e) => this._onPointerMove(e));
    window.addEventListener("pointerup", () => this._onPointerUp());
    window.addEventListener("pointercancel", () => this._onPointerUp());
    window.addEventListener("resize", () => this._keepInViewport());
  }

  _onPointerDown(e) {
    // 阻止事件冒泡至底層 3D 畫布，避免拖曳吉祥物時誤觸拉坯
    e.stopPropagation();
    e.preventDefault();

    const rect = this.el.getBoundingClientRect();
    this.isDragging = true;
    this.hasCustomPos = true;
    this.offsetX = e.clientX - rect.left;
    this.offsetY = e.clientY - rect.top;

    // 切換為 left/top 絕對座標定位，以便自由移動到畫面任意處
    this.el.style.left = `${rect.left}px`;
    this.el.style.top = `${rect.top}px`;
    this.el.style.bottom = "auto";
    this.el.style.right = "auto";
    this.el.classList.add("dragging");

    if (this.el.setPointerCapture) {
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch (_) {
        // 部分瀏覽器不支援時忽略
      }
    }
  }

  _onPointerMove(e) {
    if (!this.isDragging) return;
    e.preventDefault();

    const w = this.el.offsetWidth;
    const h = this.el.offsetHeight;
    const margin = 6;

    const nextLeft = Math.max(margin, Math.min(window.innerWidth - w - margin, e.clientX - this.offsetX));
    const nextTop = Math.max(margin, Math.min(window.innerHeight - h - margin, e.clientY - this.offsetY));

    this.el.style.left = `${nextLeft}px`;
    this.el.style.top = `${nextTop}px`;
  }

  _onPointerUp() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.el.classList.remove("dragging");
  }

  _keepInViewport() {
    if (!this.hasCustomPos) return;
    const rect = this.el.getBoundingClientRect();
    const margin = 6;
    const clampedLeft = Math.max(margin, Math.min(window.innerWidth - rect.width - margin, rect.left));
    const clampedTop = Math.max(margin, Math.min(window.innerHeight - rect.height - margin, rect.top));
    this.el.style.left = `${clampedLeft}px`;
    this.el.style.top = `${clampedTop}px`;
  }
}
