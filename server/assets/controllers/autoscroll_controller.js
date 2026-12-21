import { Controller } from '@hotwired/stimulus';

/* Keeps the processing log scrolled to the newest row while the user is at the bottom. */
export default class extends Controller {
    connect() {
        this.stick = true;
        this.observer = new MutationObserver(() => {
            if (this.stick) this.element.scrollTop = this.element.scrollHeight;
        });
        this.observer.observe(this.element, { childList: true });
        this.element.addEventListener('scroll', this.onScroll);
        this.element.scrollTop = this.element.scrollHeight;
    }

    disconnect() {
        this.observer.disconnect();
        this.element.removeEventListener('scroll', this.onScroll);
    }

    onScroll = () => {
        const el = this.element;
        this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    };
}
