(() => {
  const page = document.body.dataset.tv2Page;
  const mount = document.getElementById('tv2');
  if (!page || !mount) return;

  const ctx: TV2Client.Context = {
    page,
    root: mount,
    original: mount.innerHTML,
    mobile: location.pathname.startsWith('/mobile/'),
    params: new URLSearchParams(location.search),
    session: { name: '', role: '', demo: false, policy: { minutes: 0, percent: 0 } },
    ticketFilter: 'current',
    queueFilter: 'requests',
    clock: undefined,
    render: async () => {
      if (ctx.session.role !== (ctx.page === 'manager' ? 'QUAN_LY_RAP' : 'KHACH_HANG')) {
        TV2Client.shell(ctx, 'Chọn đúng vai trò', TV2Client.profile(ctx) + '<p>Đăng xuất và dùng tài khoản phù hợp với trang.</p>');
      } else if (ctx.page === 'seats') await TV2Client.seatSelection(ctx);
      else if (ctx.page === 'combo') await TV2Client.combo(ctx);
      else if (ctx.page === 'orders') await TV2Client.tickets(ctx);
      else if (ctx.page === 'payment') await TV2Client.checkout(ctx);
      else if (ctx.page === 'complaints') await TV2Client.complaints(ctx);
      else await TV2Client.management(ctx);

      const logout = ctx.root.querySelector<HTMLFormElement>('[data-logout]');
      if (logout) TV2Client.action(ctx, logout, async () => { await TV2Client.api('/logout', {}); TV2Client.login(ctx); });
    },
    start: async () => {
      try {
        ctx.session = await TV2Client.api<TV2Client.Session>('/session');
        await ctx.render();
      } catch (err) {
        if (err instanceof TV2Client.HttpError && err.status === 401) TV2Client.login(ctx);
        else {
          TV2Client.shell(ctx, 'XiTrum', '<button data-retry>Thử lại</button>');
          TV2Client.message(ctx, (err as Error).message, true);
          ctx.root.querySelector('[data-retry]')!.addEventListener('click', () => { void ctx.start(); });
        }
      }
    }
  };

  void ctx.start().then(() => document.body.classList.add('tv2-ready'));
})();
