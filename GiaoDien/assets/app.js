(function () {
  // Password visibility toggles
  document.querySelectorAll('[data-toggle-password]').forEach(function (btn) {
    var targetId = btn.getAttribute('data-toggle-password');
    var input = document.getElementById(targetId);
    if (!input) return;

    btn.addEventListener('click', function () {
      var isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      var icon = btn.querySelector('.material-symbols-outlined');
      if (icon) {
        icon.textContent = isPassword ? 'visibility_off' : 'visibility';
      }
    });
  });

  // Multi-step form switcher (e.g., Forgot Password flow)
  document.querySelectorAll('[data-step-container]').forEach(function (container) {
    var buttons = container.querySelectorAll('[data-step-btn]');
    var panels = container.querySelectorAll('[data-step-panel]');
    var activeClasses = ['bg-light-surface-container-lowest', 'text-light-primary', 'shadow-sm'];
    var inactiveClasses = ['text-light-on-surface-variant'];

    function showStep(step) {
      panels.forEach(function (panel) {
        var isActive = panel.getAttribute('data-step-panel') === String(step);
        panel.hidden = !isActive;
        panel.classList.toggle('hidden', !isActive);
        panel.classList.toggle('flex', isActive);
      });

      buttons.forEach(function (btn) {
        var isActive = btn.getAttribute('data-step-btn') === String(step);
        activeClasses.forEach(function (cls) {
          btn.classList.toggle(cls, isActive);
        });
        inactiveClasses.forEach(function (cls) {
          btn.classList.toggle(cls, !isActive);
        });
      });
    }

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        showStep(btn.getAttribute('data-step-btn'));
      });
    });

    container.querySelectorAll('[data-next-step]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        showStep(form.getAttribute('data-next-step'));
      });
    });
  });
})();
