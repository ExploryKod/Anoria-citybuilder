import { trimmedPicture } from './trimmedPicture.js';

/**
 * `<trimmed-picture><img data-picture="…" …></trimmed-picture>`: fills the image with what its picture draws, without the empty space around. An element of its own because
 * these icons are given as markup (`buildingIconHtml`) that many screens insert: each is filled the moment it is on the page, with nothing for the screen to call.
 */
class TrimmedPictureElement extends HTMLElement {
  connectedCallback() {
    const image = this.querySelector('img');
    const url = image.dataset.picture;
    trimmedPicture(url).then(
      ({ src }) => { image.src = src; },
      (error) => console.error(`[picture] "${url}" could not be drawn:`, error),
    );
  }
}

customElements.define('trimmed-picture', TrimmedPictureElement);
