async function updateAndReload(rawUrl) {
  try {
    let response = await fetch(rawUrl);
    let newCode = await response.text();
    
    // Save to local storage or app directory
    localStorage.setItem('zino_script', newCode);
    
    console.log("Update downloaded! Reloading...");
    location.reload();
  } catch (e) {
    console.error("ZINO problem error: " + e.message);
  }
}