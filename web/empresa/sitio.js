for (const button of document.querySelectorAll('[data-drive-video]')) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const frame = document.createElement('iframe');
    frame.src = 'https://drive.google.com/file/d/' + encodeURIComponent(button.dataset.driveVideo) + '/preview';
    frame.title = button.dataset.title;
    frame.allowFullscreen = true;
    button.replaceWith(frame);
    frame.focus();
  }, { once: true });
}
const contact = document.querySelector('#contact-form');
if (contact) {
  contact.hidden = false;
  const topic = new URLSearchParams(location.search).get('motivo');
  if (Array.from(contact.elements.motivo.options).some(option => option.value === topic)) contact.elements.motivo.value = topic;
  contact.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(contact);
    const subject = 'Consulta de DroneIntelligence: ' + fields.get('motivo');
    const body = 'Nombre: ' + fields.get('nombre') + '\nCorreo: ' + fields.get('correo') + '\n\n' + fields.get('mensaje');
    location.href = 'mailto:founders@droneintelligence.space?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  });
}
