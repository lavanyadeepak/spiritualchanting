const downloadButton = document.querySelector('#download-chants');

downloadButton.addEventListener('click', async () => {
  try {
    const environments = await fetch('/api/environments', { headers: { 'Content-Type': 'application/json' } })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Could not load environments.')));
    if (!environments.length) {
      window.alert('Add an environment before downloading chant.json.');
      return;
    }
    const options = environments.map((environment, index) => `${index + 1}. ${environment.name}`).join('\n');
    const choice = window.prompt(`Choose the environment to export:\n${options}`, '1');
    if (choice === null) return;
    const index = Number.parseInt(choice, 10) - 1;
    if (!Number.isInteger(index) || !environments[index]) {
      window.alert('Enter the number of an available environment.');
      return;
    }
    window.location.assign(`/api/download?environmentId=${encodeURIComponent(environments[index].id)}`);
  } catch (error) {
    window.alert(error.message);
  }
});
