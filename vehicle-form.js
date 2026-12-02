function enhanceVehicleForm() {
  const form = document.querySelector('#vehicleForm');
  if (!form || form.dataset.enhanced) return;
  form.dataset.enhanced = 'true';

  const typeSelect = form.querySelector('[name="type"]');
  typeSelect.insertAdjacentHTML('beforebegin', '<label class="vehicle-type-label" for="vehicleType">Vehicle type</label>');
  typeSelect.id = 'vehicleType';
  typeSelect.innerHTML = '<option value="Car">Car</option><option value="Motorcycle">Motorcycle</option><option value="Scooter">Scooter</option><option value="Van">Van</option><option value="Truck">Truck</option><option value="Bus">Bus</option><option value="Other">Other — enter below</option>';
  typeSelect.insertAdjacentHTML('afterend', '<input name="customType" class="custom-vehicle-type hidden" maxlength="40" placeholder="Enter vehicle type">');
  const customType = form.querySelector('[name="customType"]');

  typeSelect.addEventListener('change', () => {
    const isOther = typeSelect.value === 'Other';
    customType.classList.toggle('hidden', !isOther);
    customType.required = isOther;
    if (!isOther) customType.value = '';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const values = Object.fromEntries(new FormData(form));
    values.type = values.type === 'Other' ? values.customType.trim() : values.type;
    delete values.customType;
    if (!values.type) return;
    try {
      const response = await fetch('/api/vehicles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to add vehicle');
      window.location.reload();
    } catch (error) {
      const message = document.createElement('div');
      message.className = 'toast error';
      message.textContent = error.message;
      document.body.append(message);
      setTimeout(() => message.remove(), 3500);
    }
  }, true);
}

new MutationObserver(enhanceVehicleForm).observe(document.body, { childList: true, subtree: true });
enhanceVehicleForm();
