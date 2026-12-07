/** "About & sources" dialog: how to read the map, approximations, data credits and licences. */
export class Credits {
  private dlg = document.getElementById('about') as HTMLDialogElement;
  private btn = document.getElementById('about-btn') as HTMLButtonElement;

  constructor(onOpen?: () => void) {
    this.btn.addEventListener('click', () => {
      onOpen?.();
      if (typeof this.dlg.showModal === 'function') this.dlg.showModal();
      else this.dlg.setAttribute('open', '');
    });
    this.dlg.addEventListener('click', (e) => {
      // click on the backdrop closes
      if (e.target === this.dlg) this.dlg.close();
    });
    this.dlg.addEventListener('close', () => this.btn.focus());
  }
}
