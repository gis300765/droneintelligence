const contact = document.querySelector('#contact-form');
if (contact) {
  contact.hidden = false;
  const topic = new URLSearchParams(location.search).get('motivo');
  if (Array.from(contact.elements.motivo.options).some(option => option.value === topic)) contact.elements.motivo.value = topic;
  contact.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(contact);
    const subject = 'Consulta de DroneIntelligence: ' + fields.get('motivo');
    const details = [
      ['Nombre', 'nombre'], ['Correo', 'correo'], ['Organización', 'organizacion'],
      ['Teléfono', 'telefono'], ['Presupuesto estimado', 'presupuesto'],
    ];
    const body = details
      .filter(([, key]) => fields.get(key)?.trim())
      .map(([label, key]) => label + ': ' + fields.get(key).trim())
      .concat('', fields.get('mensaje').trim())
      .join('\n');
    document.querySelector('#contact-status').textContent =
      'Si tu aplicación de correo no se abre, escribe directamente a founders@droneintelligence.space.';
    location.href = 'mailto:founders@droneintelligence.space?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  });
}
