(function () {
  'use strict';

  var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var VN_PHONE_REGEX = /^0[35789][0-9]{8}$/;

  var CHANNEL_CONFIG = {
    EMAIL: {
      label: 'Địa chỉ email',
      placeholder: 'trung.nguyen@xitrum.vn',
      type: 'email',
      inputMode: 'email',
      autoComplete: 'email',
      hint: 'Nhập email để nhận mã xác thực 6 chữ số (hiệu lực 5 phút).',
      icon: 'mail',
      shortName: 'Email'
    },
    SMS: {
      label: 'Số điện thoại (SMS)',
      placeholder: '0901 234 567',
      type: 'tel',
      inputMode: 'numeric',
      autoComplete: 'tel',
      hint: 'Hỗ trợ SĐT di động Việt Nam 10 chữ số (ví dụ: 0901234567 hoặc +84901234567).',
      icon: 'sms',
      shortName: 'SMS'
    }
  };

  var ALERT_STYLES = {
    info: {
      box: 'border-info/30 bg-sky-50 text-info',
      icon: 'info'
    },
    success: {
      box: 'border-success/30 bg-green-50 text-success',
      icon: 'check_circle'
    },
    warning: {
      box: 'border-warning/30 bg-amber-50 text-warning',
      icon: 'schedule'
    },
    error: {
      box: 'border-light-error/30 bg-light-error-container text-light-on-error-container',
      icon: 'error'
    }
  };

  function formatMMSS(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds));
    var mm = String(Math.floor(s / 60)).padStart(2, '0');
    var ss = String(s % 60).padStart(2, '0');
    return mm + ':' + ss;
  }

  function normalizePhone(raw) {
    var phone = String(raw || '').trim().replace(/[\s().-]/g, '');
    if (phone.indexOf('+84') === 0) phone = '0' + phone.slice(3);
    else if (phone.indexOf('84') === 0 && phone.length === 11) phone = '0' + phone.slice(2);
    return phone;
  }

  function validateTarget(value, channel) {
    var trimmed = String(value || '').trim();
    if (!trimmed) {
      return {
        valid: false,
        message: channel === 'EMAIL' ? 'Vui lòng nhập địa chỉ email.' : 'Vui lòng nhập số điện thoại.'
      };
    }
    if (channel === 'EMAIL') {
      var email = trimmed.toLowerCase();
      if (email.length > 150 || !EMAIL_REGEX.test(email)) {
        return { valid: false, message: 'Email không đúng định dạng (ví dụ: ten@email.com).' };
      }
      return { valid: true, normalized: email };
    }
    var phone = normalizePhone(trimmed);
    if (!VN_PHONE_REGEX.test(phone)) {
      return {
        valid: false,
        message: 'Số điện thoại không hợp lệ. Vui lòng nhập SĐT di động Việt Nam 10 chữ số (ví dụ: 0901234567).'
      };
    }
    return { valid: true, normalized: phone };
  }

  function setAlert(el, type, message) {
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.classList.add('hidden');
      el.classList.remove('flex');
      el.textContent = '';
      return;
    }
    var style = ALERT_STYLES[type] || ALERT_STYLES.info;
    el.className = 'rounded border px-gutter-sm py-2.5 text-body-md flex items-start gap-2 ' + style.box;
    el.hidden = false;
    el.innerHTML = '';

    var icon = document.createElement('span');
    icon.className = 'material-symbols-outlined text-title-md shrink-0 mt-0.5';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = style.icon;

    var text = document.createElement('span');
    text.textContent = message;

    el.appendChild(icon);
    el.appendChild(text);
  }

  async function postJson(url, body) {
    var response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var payload = null;
    try {
      payload = await response.json();
    } catch (_) {
      payload = null;
    }
    return { ok: response.ok, status: response.status, data: payload || {} };
  }

  function initOtpFlow(root) {
    var purpose = root.getAttribute('data-otp-purpose') || 'REGISTER';
    var apiBase = root.getAttribute('data-otp-api') || '/api/tv2/otp';
    var authBase = apiBase.replace(/\/otp\/?$/, '/auth');

    var state = {
      channel: 'EMAIL',
      savedTargets: { EMAIL: '', SMS: '' },
      activeTarget: '',
      maskedTarget: '',
      resendRemaining: 0,
      expiresRemaining: 0,
      resendTimer: null,
      expiryTimer: null,
      otpLocked: false,
      otpVerified: false,
      devCode: '',
      busy: false
    };

    // Elements
    var stepButtons = root.querySelectorAll('[data-otp-step-tab]');
    var stepPanels = root.querySelectorAll('[data-otp-panel]');
    var channelRadios = root.querySelectorAll('[data-otp-channel-radio]');
    var channelCards = root.querySelectorAll('[data-otp-channel-card]');

    var requestForm = root.querySelector('[data-otp-request-form]');
    var targetLabel = root.querySelector('[data-otp-target-label]');
    var targetIcon = root.querySelector('[data-otp-target-icon]');
    var targetInput = root.querySelector('[data-otp-target-input]');
    var targetHint = root.querySelector('[data-otp-target-hint]');
    var targetError = root.querySelector('[data-otp-target-error]');
    var requestAlert = root.querySelector('[data-otp-request-alert]');
    var requestSubmitBtn = root.querySelector('[data-otp-request-submit]');

    var verifyForm = root.querySelector('[data-otp-verify-form]');
    var otpGroup = root.querySelector('[data-otp-digits]');
    var digitInputs = otpGroup ? Array.prototype.slice.call(otpGroup.querySelectorAll('input')) : [];
    var verifyTargetText = root.querySelector('[data-otp-verify-target]');
    var verifyChannelText = root.querySelector('[data-otp-verify-channel]');
    var verifyAlert = root.querySelector('[data-otp-verify-alert]');
    var verifySubmitBtn = root.querySelector('[data-otp-verify-submit]');
    var resendBtn = root.querySelector('[data-otp-resend-btn]');
    var resendCountdownText = root.querySelector('[data-otp-resend-countdown]');
    var expiryBadge = root.querySelector('[data-otp-expiry-countdown]');
    var changeTargetBtn = root.querySelector('[data-otp-change-target]');

    var devBox = root.querySelector('[data-otp-dev-box]');
    var devCodeEl = root.querySelector('[data-otp-dev-code]');
    var devFillBtn = root.querySelector('[data-otp-dev-fill]');

    var resetForm = root.querySelector('[data-otp-reset-form]');
    var resetAlert = root.querySelector('[data-otp-reset-alert]');
    var resetSubmitBtn = root.querySelector('[data-otp-reset-submit]');
    var resetPasswordInput = root.querySelector('[data-otp-new-password]');
    var resetConfirmInput = root.querySelector('[data-otp-confirm-password]');

    var successSummary = root.querySelector('[data-otp-success-summary]');

    function stopTimers() {
      if (state.resendTimer) {
        clearInterval(state.resendTimer);
        state.resendTimer = null;
      }
      if (state.expiryTimer) {
        clearInterval(state.expiryTimer);
        state.expiryTimer = null;
      }
    }

    function showStep(stepNumber) {
      stepPanels.forEach(function (panel) {
        var active = panel.getAttribute('data-otp-panel') === String(stepNumber);
        panel.hidden = !active;
        panel.classList.toggle('hidden', !active);
        panel.classList.toggle('flex', active);
      });

      stepButtons.forEach(function (tab) {
        var tabStep = Number(tab.getAttribute('data-otp-step-tab'));
        var isCurrent = tabStep === Number(stepNumber);
        var isDone = tabStep < Number(stepNumber);
        tab.classList.toggle('bg-light-surface-container-lowest', isCurrent);
        tab.classList.toggle('text-light-primary', isCurrent);
        tab.classList.toggle('shadow-sm', isCurrent);
        tab.classList.toggle('text-success', isDone && !isCurrent);
        tab.classList.toggle('text-light-on-surface-variant', !isCurrent && !isDone);
        tab.setAttribute('aria-current', isCurrent ? 'step' : 'false');
      });
    }

    function renderChannel(channel, preserveFocus) {
      if (!CHANNEL_CONFIG[channel]) return;
      if (targetInput && state.channel !== channel) {
        state.savedTargets[state.channel] = targetInput.value;
      }
      state.channel = channel;
      var cfg = CHANNEL_CONFIG[channel];

      channelRadios.forEach(function (radio) {
        radio.checked = radio.value === channel;
      });
      channelCards.forEach(function (card) {
        var isSelected = card.getAttribute('data-otp-channel-card') === channel;
        card.classList.toggle('border-light-primary', isSelected);
        card.classList.toggle('bg-light-primary/5', isSelected);
        card.classList.toggle('text-light-primary', isSelected);
        card.classList.toggle('shadow-sm', isSelected);
        card.classList.toggle('border-light-outline-variant', !isSelected);
        card.classList.toggle('bg-light-surface-container-lowest', !isSelected);
        card.classList.toggle('text-light-on-surface-variant', !isSelected);
      });

      if (targetLabel) targetLabel.textContent = cfg.label;
      if (targetIcon) targetIcon.textContent = cfg.icon;
      if (targetHint) targetHint.textContent = cfg.hint;
      if (targetInput) {
        targetInput.type = cfg.type;
        targetInput.inputMode = cfg.inputMode;
        targetInput.placeholder = cfg.placeholder;
        targetInput.setAttribute('autocomplete', cfg.autoComplete);
        targetInput.value = state.savedTargets[channel] || '';
        targetInput.classList.toggle('font-mono', channel === 'SMS');
        targetInput.classList.toggle('tabular-nums', channel === 'SMS');
        targetInput.classList.remove('border-light-error');
        if (preserveFocus) targetInput.focus();
      }
      if (targetError) {
        targetError.hidden = true;
        targetError.classList.add('hidden');
        targetError.textContent = '';
      }
      setAlert(requestAlert, 'info', '');
    }

    function setOtpInputsDisabled(disabled) {
      digitInputs.forEach(function (input) {
        input.disabled = disabled;
      });
      if (verifySubmitBtn) verifySubmitBtn.disabled = disabled;
    }

    function clearOtpErrorStyle() {
      digitInputs.forEach(function (input) {
        input.classList.remove('is-error');
      });
    }

    function triggerOtpErrorEffect() {
      digitInputs.forEach(function (input) {
        input.classList.add('is-error');
      });
      if (otpGroup) {
        otpGroup.classList.remove('otp-shake');
        void otpGroup.offsetWidth;
        otpGroup.classList.add('otp-shake');
      }
    }

    function resetOtpDigits() {
      digitInputs.forEach(function (input) {
        input.value = '';
        input.classList.remove('is-filled', 'is-error');
      });
    }

    function getOtpValue() {
      return digitInputs.map(function (i) { return i.value; }).join('');
    }

    function fillDigitsFrom(startIndex, rawText) {
      var digits = String(rawText || '').replace(/\D/g, '');
      if (!digits) return;
      var start = digits.length >= digitInputs.length ? 0 : startIndex;
      for (var i = 0; i < digits.length && (start + i) < digitInputs.length; i++) {
        digitInputs[start + i].value = digits[i];
        digitInputs[start + i].classList.add('is-filled');
        digitInputs[start + i].classList.remove('is-error');
      }
      var focusIdx = Math.min(digitInputs.length - 1, start + digits.length);
      if (start + digits.length >= digitInputs.length) focusIdx = digitInputs.length - 1;
      digitInputs[focusIdx].focus();
    }

    function updateResendUI() {
      if (!resendBtn || !resendCountdownText) return;
      if (state.resendRemaining > 0) {
        resendBtn.disabled = true;
        resendCountdownText.textContent = 'Gửi lại sau ' + formatMMSS(state.resendRemaining);
        resendBtn.classList.add('opacity-60', 'cursor-not-allowed');
      } else {
        resendBtn.disabled = false;
        resendCountdownText.textContent = 'Gửi lại mã';
        resendBtn.classList.remove('opacity-60', 'cursor-not-allowed');
      }
    }

    function updateExpiryUI() {
      if (!expiryBadge) return;
      if (state.expiresRemaining > 0) {
        expiryBadge.textContent = 'Hiệu lực còn ' + formatMMSS(state.expiresRemaining);
        expiryBadge.classList.remove('text-light-error');
        expiryBadge.classList.add('text-light-on-surface-variant');
      } else {
        expiryBadge.textContent = 'Mã đã hết hạn';
        expiryBadge.classList.remove('text-light-on-surface-variant');
        expiryBadge.classList.add('text-light-error');
      }
    }

    function startResendCountdown(seconds) {
      if (state.resendTimer) clearInterval(state.resendTimer);
      state.resendRemaining = Math.max(0, Math.floor(seconds));
      updateResendUI();
      if (state.resendRemaining <= 0) return;

      state.resendTimer = setInterval(function () {
        state.resendRemaining = Math.max(0, state.resendRemaining - 1);
        updateResendUI();
        if (state.resendRemaining === 0) {
          clearInterval(state.resendTimer);
          state.resendTimer = null;
        }
      }, 1000);
    }

    function startExpiryCountdown(seconds) {
      if (state.expiryTimer) clearInterval(state.expiryTimer);
      state.expiresRemaining = Math.max(0, Math.floor(seconds));
      updateExpiryUI();
      if (state.expiresRemaining <= 0) return;

      state.expiryTimer = setInterval(function () {
        state.expiresRemaining = Math.max(0, state.expiresRemaining - 1);
        updateExpiryUI();
        if (state.expiresRemaining === 0) {
          clearInterval(state.expiryTimer);
          state.expiryTimer = null;
          if (!state.otpVerified) {
            state.otpLocked = true;
            setOtpInputsDisabled(true);
            setAlert(
              verifyAlert,
              'warning',
              'Mã OTP đã hết hạn. Vui lòng bấm "Gửi lại mã" để nhận mã mới.'
            );
          }
        }
      }, 1000);
    }

    function showDevPreview(code) {
      state.devCode = code || '';
      if (!devBox || !devCodeEl) return;
      if (code) {
        devCodeEl.textContent = code;
        devBox.hidden = false;
        devBox.classList.remove('hidden');
        devBox.classList.add('flex');
      } else {
        devBox.hidden = true;
        devBox.classList.add('hidden');
        devBox.classList.remove('flex');
      }
    }

    function setButtonBusy(btn, busy, busyLabel, defaultLabel) {
      if (!btn) return;
      btn.disabled = busy;
      btn.classList.toggle('opacity-70', busy);
      var span = btn.querySelector('[data-btn-label]') || btn.querySelector('span');
      if (span) {
        if (busy) {
          if (!btn.getAttribute('data-original-label')) {
            btn.setAttribute('data-original-label', defaultLabel || span.textContent);
          }
          span.textContent = busyLabel;
        } else {
          span.textContent = btn.getAttribute('data-original-label') || defaultLabel || span.textContent;
        }
      }
    }

    async function sendOtpRequest(isResend) {
      if (state.busy) return;
      var rawTarget = isResend ? state.activeTarget : (targetInput ? targetInput.value : '');
      var check = validateTarget(rawTarget, state.channel);

      if (!check.valid) {
        if (!isResend && targetInput) {
          targetInput.classList.add('border-light-error');
          targetInput.focus();
        }
        if (!isResend && targetError) {
          targetError.textContent = check.message;
          targetError.hidden = false;
          targetError.classList.remove('hidden');
        }
        setAlert(isResend ? verifyAlert : requestAlert, 'error', check.message);
        return;
      }

      if (!isResend && purpose === 'REGISTER') {
        var nameInput = root.querySelector('[data-reg-name]');
        var pwInput = root.querySelector('[data-reg-password]');
        var termsInput = root.querySelector('[data-reg-terms]');
        if (nameInput && !nameInput.value.trim()) {
          nameInput.focus();
          setAlert(requestAlert, 'error', 'Vui lòng nhập họ và tên.');
          return;
        }
        if (pwInput && pwInput.value.length < 8) {
          pwInput.focus();
          setAlert(requestAlert, 'error', 'Mật khẩu phải có tối thiểu 8 ký tự.');
          return;
        }
        if (termsInput && !termsInput.checked) {
          termsInput.focus();
          setAlert(requestAlert, 'error', 'Vui lòng đồng ý với Điều khoản sử dụng để tiếp tục.');
          return;
        }
      }

      if (targetError) {
        targetError.hidden = true;
        targetError.classList.add('hidden');
      }
      if (targetInput) targetInput.classList.remove('border-light-error');
      setAlert(requestAlert, 'info', '');

      state.busy = true;
      var activeBtn = isResend ? resendBtn : requestSubmitBtn;
      if (activeBtn) {
        setButtonBusy(activeBtn, true, 'Đang gửi mã...', isResend ? 'Gửi lại mã' : 'Gửi mã OTP');
      }

      try {
        var res = await postJson(apiBase + '/request', {
          target: check.normalized,
          channel: state.channel,
          purpose: purpose
        });

        if (!res.ok) {
          if (res.data.code === 'OTP_COOLDOWN' && typeof res.data.retryAfterSeconds === 'number') {
            if (isResend) startResendCountdown(res.data.retryAfterSeconds);
            setAlert(isResend ? verifyAlert : requestAlert, 'warning', res.data.message);
          } else {
            setAlert(isResend ? verifyAlert : requestAlert, 'error', res.data.message || 'Không gửi được mã OTP.');
          }
          return;
        }

        state.activeTarget = check.normalized;
        state.maskedTarget = res.data.target || check.normalized;
        state.savedTargets[state.channel] = rawTarget.trim();
        state.otpLocked = false;
        state.otpVerified = false;

        if (verifyTargetText) verifyTargetText.textContent = state.maskedTarget;
        if (verifyChannelText) verifyChannelText.textContent = CHANNEL_CONFIG[state.channel].shortName;

        resetOtpDigits();
        setOtpInputsDisabled(false);
        showDevPreview(res.data.devPreviewCode || '');
        startResendCountdown(res.data.resendAfterSeconds || 60);
        startExpiryCountdown(res.data.expiresInSeconds || 300);

        showStep(2);
        setAlert(
          verifyAlert,
          'success',
          isResend
            ? 'Đã gửi lại mã OTP mới qua ' + CHANNEL_CONFIG[state.channel].shortName + ' tới ' + state.maskedTarget + '.'
            : (res.data.message || 'Mã OTP đã được gửi thành công.')
        );

        if (digitInputs[0]) {
          setTimeout(function () { digitInputs[0].focus(); }, 60);
        }
      } catch (_) {
        var msg = location.protocol === 'file:'
          ? 'Bạn đang mở file HTML trực tiếp. Vui lòng chạy server dev (npm run dev:otp trong thư mục GiaoDien) rồi truy cập qua http://127.0.0.1:3000.'
          : 'Không kết nối được tới máy chủ OTP. Vui lòng đảm bảo backend đang chạy và thử lại.';
        setAlert(isResend ? verifyAlert : requestAlert, 'error', msg);
      } finally {
        state.busy = false;
        if (activeBtn && activeBtn !== resendBtn) {
          setButtonBusy(activeBtn, false, '', 'Gửi mã OTP');
        } else if (resendBtn) {
          resendBtn.classList.remove('opacity-70');
          updateResendUI();
        }
      }
    }

    async function handleVerifySubmit(e) {
      e.preventDefault();
      if (state.busy || state.otpLocked) return;

      var code = getOtpValue();
      if (code.length !== 6) {
        var firstEmpty = digitInputs.find(function (i) { return !i.value; });
        triggerOtpErrorEffect();
        setAlert(verifyAlert, 'error', 'Vui lòng nhập đủ 6 chữ số OTP.');
        if (firstEmpty) firstEmpty.focus();
        return;
      }

      state.busy = true;
      setButtonBusy(verifySubmitBtn, true, 'Đang xác minh...', purpose === 'REGISTER' ? 'Xác minh & hoàn tất đăng ký' : 'Xác minh mã OTP');

      try {
        var res = await postJson(apiBase + '/verify', {
          target: state.activeTarget,
          channel: state.channel,
          purpose: purpose,
          code: code
        });

        if (!res.ok) {
          var errCode = res.data.code;
          triggerOtpErrorEffect();

          if (errCode === 'OTP_EXPIRED' || errCode === 'OTP_MAX_ATTEMPTS' || errCode === 'OTP_ALREADY_USED') {
            state.otpLocked = true;
            setOtpInputsDisabled(true);
            setAlert(verifyAlert, errCode === 'OTP_EXPIRED' ? 'warning' : 'error', res.data.message);
          } else {
            setAlert(verifyAlert, 'error', res.data.message || 'Mã OTP không hợp lệ.');
            if (digitInputs[0]) {
              digitInputs[0].focus();
              digitInputs[0].select();
            }
          }
          return;
        }

        // Verified successfully!
        state.otpVerified = true;
        stopTimers();
        clearOtpErrorStyle();
        showDevPreview('');

        if (purpose === 'REGISTER') {
          var nameInput = root.querySelector('[data-reg-name]');
          var pwInput = root.querySelector('[data-reg-password]');
          var displayName = nameInput && nameInput.value.trim() ? nameInput.value.trim() : 'Thành viên mới';
          var regPassword = pwInput ? pwInput.value : '';
          var regRes = await postJson(authBase + '/register', {
            name: displayName,
            target: state.activeTarget,
            channel: state.channel,
            password: regPassword
          });
          if (!regRes.ok) {
            state.otpVerified = false;
            setAlert(verifyAlert, 'error', regRes.data.message || 'Không thể hoàn tất đăng ký tài khoản.');
            return;
          }
          if (successSummary) {
            successSummary.textContent = regRes.data.devMode
              ? 'Tài khoản của ' + displayName + ' đã xác minh ' + CHANNEL_CONFIG[state.channel].shortName +
                ' (' + state.maskedTarget + ') thành công trong chế độ dev/mock.'
              : 'Tài khoản của ' + displayName + ' đã được tạo và xác minh ' + CHANNEL_CONFIG[state.channel].shortName +
                ' (' + state.maskedTarget + ') thành công. Bạn có thể đăng nhập ngay.';
          }
          showStep(3);
        } else {
          showStep(3);
          setAlert(
            resetAlert,
            'success',
            'Xác minh OTP qua ' + CHANNEL_CONFIG[state.channel].shortName + ' (' + state.maskedTarget + ') thành công. Hãy đặt mật khẩu mới.'
          );
          if (resetPasswordInput) {
            setTimeout(function () { resetPasswordInput.focus(); }, 60);
          }
        }
      } catch (_) {
        setAlert(verifyAlert, 'error', 'Không kết nối được tới máy chủ OTP. Vui lòng thử lại.');
      } finally {
        state.busy = false;
        if (!state.otpLocked && !state.otpVerified) {
          setButtonBusy(verifySubmitBtn, false, '', purpose === 'REGISTER' ? 'Xác minh & hoàn tất đăng ký' : 'Xác minh mã OTP');
        } else {
          verifySubmitBtn.classList.remove('opacity-70');
          var span = verifySubmitBtn && (verifySubmitBtn.querySelector('[data-btn-label]') || verifySubmitBtn.querySelector('span'));
          if (span && verifySubmitBtn.getAttribute('data-original-label')) {
            span.textContent = verifySubmitBtn.getAttribute('data-original-label');
          }
        }
      }
    }

    async function handleResetPasswordSubmit(e) {
      e.preventDefault();
      var pw = resetPasswordInput ? resetPasswordInput.value : '';
      var confirmPw = resetConfirmInput ? resetConfirmInput.value : '';

      if (pw.length < 8) {
        setAlert(resetAlert, 'error', 'Mật khẩu mới phải có tối thiểu 8 ký tự.');
        if (resetPasswordInput) resetPasswordInput.focus();
        return;
      }
      if (resetConfirmInput && pw !== confirmPw) {
        setAlert(resetAlert, 'error', 'Mật khẩu xác nhận không khớp.');
        resetConfirmInput.focus();
        return;
      }

      if (resetSubmitBtn) {
        resetSubmitBtn.disabled = true;
      }
      try {
        var resetRes = await postJson(authBase + '/reset-password', {
          target: state.activeTarget,
          channel: state.channel,
          password: pw
        });
        if (!resetRes.ok) {
          setAlert(resetAlert, 'error', resetRes.data.message || 'Không thể cập nhật mật khẩu mới.');
          if (resetSubmitBtn) resetSubmitBtn.disabled = false;
          return;
        }
        if (successSummary) {
          successSummary.textContent = resetRes.data.devMode
            ? 'Mật khẩu cho tài khoản ' + state.maskedTarget + ' đã được xác thực OTP và cập nhật thành công (chế độ dev/mock).'
            : 'Mật khẩu cho tài khoản ' + state.maskedTarget + ' đã được cập nhật thành công. Bạn có thể đăng nhập bằng mật khẩu mới.';
        }
        showStep(4);
      } catch (_) {
        setAlert(resetAlert, 'error', 'Không kết nối được tới máy chủ. Vui lòng thử lại.');
        if (resetSubmitBtn) resetSubmitBtn.disabled = false;
      }
    }

    // Bind channel switch
    channelRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (radio.checked) renderChannel(radio.value, true);
      });
    });

    if (targetInput) {
      targetInput.addEventListener('input', function () {
        state.savedTargets[state.channel] = targetInput.value;
        targetInput.classList.remove('border-light-error');
        if (targetError) {
          targetError.hidden = true;
          targetError.classList.add('hidden');
        }
      });
    }

    // Bind 6 OTP digit inputs
    digitInputs.forEach(function (input, idx) {
      input.addEventListener('input', function () {
        clearOtpErrorStyle();
        var cleaned = input.value.replace(/\D/g, '');
        if (!cleaned) {
          input.value = '';
          input.classList.remove('is-filled');
          return;
        }
        if (cleaned.length > 1) {
          fillDigitsFrom(idx, cleaned);
          return;
        }
        input.value = cleaned;
        input.classList.add('is-filled');
        if (idx < digitInputs.length - 1) {
          digitInputs[idx + 1].focus();
          digitInputs[idx + 1].select();
        }
      });

      input.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace') {
          if (input.value) {
            input.value = '';
            input.classList.remove('is-filled');
            clearOtpErrorStyle();
          } else if (idx > 0) {
            e.preventDefault();
            digitInputs[idx - 1].focus();
            digitInputs[idx - 1].value = '';
            digitInputs[idx - 1].classList.remove('is-filled');
            clearOtpErrorStyle();
          }
        } else if (e.key === 'ArrowLeft' && idx > 0) {
          e.preventDefault();
          digitInputs[idx - 1].focus();
          digitInputs[idx - 1].select();
        } else if (e.key === 'ArrowRight' && idx < digitInputs.length - 1) {
          e.preventDefault();
          digitInputs[idx + 1].focus();
          digitInputs[idx + 1].select();
        } else if (e.key === 'Home') {
          e.preventDefault();
          digitInputs[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          digitInputs[digitInputs.length - 1].focus();
        }
      });

      input.addEventListener('focus', function () {
        input.select();
      });

      input.addEventListener('paste', function (e) {
        var pasted = (e.clipboardData || window.clipboardData).getData('text');
        if (!pasted) return;
        e.preventDefault();
        clearOtpErrorStyle();
        fillDigitsFrom(idx, pasted);
      });
    });

    if (requestForm) {
      requestForm.addEventListener('submit', function (e) {
        e.preventDefault();
        void sendOtpRequest(false);
      });
    }

    if (verifyForm) {
      verifyForm.addEventListener('submit', handleVerifySubmit);
    }

    if (resendBtn) {
      resendBtn.addEventListener('click', function () {
        if (state.resendRemaining > 0 || state.busy) return;
        void sendOtpRequest(true);
      });
    }

    if (changeTargetBtn) {
      changeTargetBtn.addEventListener('click', function () {
        stopTimers();
        showDevPreview('');
        state.otpLocked = false;
        state.otpVerified = false;
        setAlert(verifyAlert, 'info', '');
        showStep(1);
        if (targetInput) targetInput.focus();
      });
    }

    if (devFillBtn) {
      devFillBtn.addEventListener('click', function () {
        if (!state.devCode || state.otpLocked) return;
        fillDigitsFrom(0, state.devCode);
      });
    }

    if (resetForm) {
      resetForm.addEventListener('submit', handleResetPasswordSubmit);
    }

    // Initialize default view
    renderChannel(root.getAttribute('data-otp-default-channel') || 'EMAIL', false);
    showStep(1);
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-otp-flow]').forEach(initOtpFlow);
  });
})();
