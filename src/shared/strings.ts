/**
 * Every text the app shows, in English, with its Vietnamese translation. `{0}` stands for a
 * value. The compiler refuses texts that are not in this list.
 */
const VIETNAMESE = {
  // Speech bubbles. At most 20 characters; the ones a session can show for long, 17.
  'Thinking...': 'Đang nghĩ...',
  'Compacting...': 'Đang tóm tắt...',
  'Reading...': 'Đang đọc...',
  'Browsing...': 'Đang tra web...',
  'Editing...': 'Đang sửa...',
  'Running...': 'Đang chạy...',
  'Need input!': 'Cần bạn trả lời!',
  'Question for you': 'Có câu hỏi!',
  'Approve the plan?': 'Duyệt kế hoạch?',
  'Allow {0}?': 'Duyệt {0}?',
  'Limit reached': 'Hết hạn mức',
  'Check billing': 'Lỗi thanh toán',
  'Account on hold': 'Tài khoản bị khóa',
  'Please sign in': 'Cần đăng nhập',
  'Server error': 'Lỗi máy chủ',
  'Unknown model': 'Sai tên model',
  'Answer too long': 'Trả lời quá dài',
  'Request refused': 'Bị từ chối',
  'Turn failed': 'Lượt bị lỗi',
  'No coffee, no code!': 'Có cà phê mới làm!',
  'Back to work!': 'Làm tiếp thôi!',
  'Thanks, boss!': 'Cảm ơn sếp!',
  'On it!!': 'Làm ngay đây!!',
  'Done in {0}!': 'Xong sau {0}!',
  'No news for {0}': 'Im lặng {0}',
  '1 helper at work': '1 trợ lý đang làm',
  '{0} helpers': '{0} trợ lý',

  // Times.
  '{0}s': '{0} giây',
  '{0}m': '{0} phút',
  '{0}h {1}m': '{0}h {1}p',
  'under 1m': 'dưới 1 phút',

  // List of sessions and toolbar.
  'resting': 'đang nghỉ',
  'done': 'xong',
  'error': 'lỗi',
  'working': 'đang làm',
  'and {0} more': 'và {0} mục nữa',
  'Click to open its app': 'Bấm để mở app của phiên này',
  'Keep this session at a desk': 'Luôn giữ phiên này ở bàn',
  'Let go of this session': 'Bỏ ghim phiên này',
  'Do not hear this session': 'Tắt tiếng phiên này',
  'Hear this session again': 'Bật lại tiếng phiên này',
  'Drag to move': 'Kéo để di chuyển',
  'Whip the bot': 'Quất bot',
  'Bring the bot a coffee': 'Mời bot cà phê',
  'Mute': 'Tắt tiếng',
  'Unmute': 'Bật tiếng',
  'Hide (show again from the tray)': 'Ẩn (mở lại từ menu)',

  // Menu.
  'Show Overlay': 'Hiện overlay',
  'Hide Overlay': 'Ẩn overlay',
  'Trigger Whip': 'Quất roi',
  'Weapon': 'Vũ khí',
  'Whip': 'Roi da',
  'Feather': 'Lông vũ',
  'Keyboard': 'Bàn phím',
  'Fish': 'Con cá',
  'Mute Sound': 'Tắt tiếng',
  'Unmute Sound': 'Bật tiếng',
  'Sound': 'Âm thanh',
  'Sound (quiet hours now)': 'Âm thanh (đang giờ yên lặng)',
  'Low Volume': 'Âm lượng nhỏ',
  'Medium Volume': 'Âm lượng vừa',
  'High Volume': 'Âm lượng to',
  'Beep Voices': 'Giọng nói bíp bíp',
  'Typing Sound': 'Tiếng gõ phím',
  'No Quiet Hours': 'Không có giờ yên lặng',
  'Quiet from {0} to {1}': 'Yên lặng từ {0} đến {1}',
  'Look': 'Hiển thị',
  'Small': 'Nhỏ',
  'Medium': 'Vừa',
  'Large': 'Lớn',
  '{0}% Opaque': 'Độ đậm {0}%',
  'One Desk for Everyone': 'Một bàn dùng chung',
  'Up to {0} Desks': 'Tối đa {0} bàn',
  'Always on Top': 'Luôn nằm trên cùng',
  'Reduce Flashes and Shaking': 'Giảm chớp và rung',
  'Hide over Full-Screen Apps': 'Ẩn khi có app toàn màn hình',
  'Hide from Screen Recording': 'Ẩn khi quay màn hình',
  'Reset Position': 'Đưa về vị trí ban đầu',
  'Reminders': 'Nhắc nhở',
  'Open Questions': 'Nhắc câu hỏi chưa trả lời',
  'Ignore Long Silence': 'Không nhắc khi im lặng lâu',
  'After {0} Silent Minutes': 'Nhắc sau {0} phút im lặng',
  'Shortcut': 'Phím tắt',
  'Off': 'Tắt',
  '{0} (not available)': '{0} (không dùng được)',
  'Language': 'Ngôn ngữ',
  'Same as the System': 'Theo hệ thống',
  'Connect Agents': 'Kết nối agent',
  'not installed': 'chưa cài',
  'connect...': 'kết nối...',
  'connected': 'đã kết nối',
  'update...': 'cập nhật...',
  'settings file has an error': 'file cài đặt bị lỗi',
  'Stats': 'Thống kê',
  'Whips: {0}': 'Số lần quất: {0}',
  'Best combo: {0}': 'Combo cao nhất: {0}',
  'Coffees: {0}': 'Cà phê đã mời: {0}',
  'Finished by {0}: {1}': '{0} làm xong: {1}',
  'Journal': 'Nhật ký',
  'Today': 'Hôm nay',
  'Last 7 Days': '7 ngày qua',
  '{0}, waited {1} for you': '{0}, chờ bạn {1}',
  'Keep a Journal': 'Ghi nhật ký',
  'Clear Journal': 'Xóa nhật ký',
  'Open at Login': 'Tự mở khi bật máy',
  'Settings...': 'Cài đặt...',
  'Check for Updates...': 'Kiểm tra bản mới...',
  'Quit': 'Thoát',
  'Hooks: starting...': 'Hook: đang khởi động...',
  'Hooks: {0}': 'Hook: {0}',
  'Hooks off: port {0} in use': 'Hook tắt: cổng {0} đang bận',
  'Hooks off: see log': 'Hook tắt: xem log',

  // Achievements.
  'First Crack': 'Phát roi đầu tiên',
  'Whip once': 'Quất một lần',
  'Overclocker': 'Ép xung',
  '5 in a row': '5 lần liên tiếp',
  'Unstoppable': 'Không thể cản',
  '25 in a row': '25 lần liên tiếp',
  'Deadline Day': 'Ngày deadline',
  '100 whips': 'Quất 100 lần',
  'Whip Master': 'Bậc thầy roi da',
  '1000 whips': 'Quất 1000 lần',
  'Shipped It': 'Đã giao hàng',
  '10 finished turns': '10 lượt làm xong',
  'Factory Line': 'Dây chuyền',
  '100 finished turns': '100 lượt làm xong',
  'Team Player': 'Làm việc nhóm',
  'A finished turn from two agents': 'Hai agent cùng có lượt làm xong',
  'Good Boss': 'Sếp tốt',
  'End a strike with coffee': 'Dừng đình công bằng cà phê',

  // Notifications and dialogs.
  '{0} needs you': '{0} cần bạn',
  '{0} has gone quiet': '{0} đang im lặng',
  'No news for {0} minutes. Something may be stuck.': 'Không có tin gì {0} phút rồi. Có thể đang bị kẹt.',
  'Connect {0}?': 'Kết nối {0}?',
  'Disconnect {0}?': 'Ngắt kết nối {0}?',
  'This removes the hooks of Claude Whipper from {0}.': 'Thao tác này gỡ hook của Claude Whipper khỏi {0}.',
  'This adds hooks to {0}, so {1} can tell the overlay what it is doing. They pass their data to this app on your computer only.':
    'Thao tác này thêm hook vào {0} để {1} báo cho overlay biết đang làm gì. Dữ liệu chỉ gửi tới app này trên máy bạn.',
  'Everything else in the file stays, and a backup is saved next to it.':
    'Phần còn lại của file giữ nguyên, và có bản sao lưu nằm cạnh.',
  'Connect': 'Kết nối',
  'Disconnect': 'Ngắt kết nối',
  'Update': 'Cập nhật',
  'Cancel': 'Hủy',
  '{0} is connected.': 'Đã kết nối {0}.',
  '{0} is disconnected.': 'Đã ngắt kết nối {0}.',
  'Codex asks you to approve new hooks: run /hooks in Codex.': 'Codex cần bạn duyệt hook mới: chạy /hooks trong Codex.',
  'Open {0} sessions may need a restart.': 'Các phiên {0} đang mở có thể cần khởi động lại.',
  'Backup: {0}': 'Bản sao lưu: {0}',
  'Could not change {0}': 'Không sửa được {0}',
  'Version {0} is the latest.': 'Bản {0} là mới nhất.',
  'Version {0} is available.': 'Đã có bản {0}.',
  'Open Download Page': 'Mở trang tải',
  'Later': 'Để sau',
  'Could not check for updates.': 'Không kiểm tra được bản mới.',

  // Settings window.
  'Claude Whipper Settings': 'Cài đặt Claude Whipper',
  'General': 'Chung',
  'Sound on': 'Bật tiếng',
  'Volume': 'Âm lượng',
  'Low': 'Nhỏ',
  'High': 'To',
  'Quiet hours': 'Giờ yên lặng',
  'from': 'từ',
  'to': 'đến',
  'Size': 'Kích thước',
  'Opacity': 'Độ đậm',
  'Desks': 'Số bàn',
  'Record...': 'Ghi phím...',
  'Press the keys': 'Hãy bấm phím',
  'No shortcut': 'Không có phím tắt',
  'Remove': 'Bỏ',
  'Another app uses this shortcut, or it is not allowed.': 'App khác đang dùng phím này, hoặc phím không hợp lệ.',
  'Use at least one of {0} with another key, or a function key.': 'Dùng ít nhất một phím {0} cùng một phím khác, hoặc một phím F.',
  'Pick one to try it on the bot.': 'Chọn một món để thử lên bot.',
  'Remind me of open questions': 'Nhắc khi có câu hỏi chưa trả lời',
  'Remind me after a silence of': 'Nhắc khi im lặng quá',
  'minutes (0 for never)': 'phút (0 là không nhắc)',
  'Keep a journal of time per project': 'Ghi lại thời gian cho từng dự án',
  'It stays on this computer.': 'Chỉ lưu trên máy này.',
  'Agents': 'Agent',
  'Open Settings File': 'Mở file cài đặt',
  'Version {0}': 'Bản {0}',
} as const;

export type Text = keyof typeof VIETNAMESE;

export const LANGUAGES = ['en', 'vi'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Every English text with its translation, for the tests. */
export const texts = (): [string, string][] => Object.entries(VIETNAMESE);

/** A text in the user's language. */
export function say(language: Language, text: Text, ...values: readonly (string | number)[]): string {
  const template: string = language === 'vi' ? VIETNAMESE[text] : text;
  return template.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? ''));
}

/** The label of an event. Our own labels are translated, those of other programs are not. */
export function sayLabel(language: Language, label: string): string {
  if (Object.hasOwn(VIETNAMESE, label)) return say(language, label as Text);
  const [, tool] = /^Allow (.+)\?$/.exec(label) ?? [];
  return tool === undefined ? label : say(language, 'Allow {0}?', tool);
}

/** `42s`, `4m`, `1h 5m`. */
export function roughTime(language: Language, seconds: number): string {
  if (seconds < 60) return say(language, '{0}s', Math.floor(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return say(language, '{0}m', minutes);
  return say(language, '{0}h {1}m', Math.floor(minutes / 60), minutes % 60);
}
