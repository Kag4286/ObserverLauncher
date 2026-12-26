// app.js — ObserverLauncher Remote Web Dashboard 3.0. No framework, no bundler.
// Bearer-authenticated fetch + SSE live stream (/events) with 4s polling fallback,
// dual-token Admin/Viewer roles, #token= QR auto-login, inline SVG sparklines,
// Console level filters/pause/download, full Players/Backups/Config/Content tabs.
(function () {
  const LOCALES = {
    en: { title: 'Remote', status: 'Status', playersTitle: 'Players', consoleTitle: 'Console',
      tabOverview: 'Overview', tabConfig: 'Config', tabContent: 'Content',
      commandTitle: 'Command', commandHint: 'Single line', autoRefresh: 'Auto', refresh: 'Refresh',
      send: 'Send', forget: 'Forget token', gateHint: 'Paste your remote token to continue.',
      connect: 'Connect', online: 'Online', whitelist: 'Whitelist', banned: 'Banned', ops: 'Ops',
      running: 'Running', stopped: 'Stopped', starting: 'Starting', stopping: 'Stopping',
      software: 'Software', java: 'Java', path: 'Folder', tps: 'TPS', uptime: 'Uptime', cpu: 'CPU', ram: 'RAM',
      live: 'Live', polling: 'Polling', filterPh: 'Filter logs…', clear: 'Clear',
      lvlAll: 'All', pause: 'Pause', resume: 'Resume', downloadLog: 'Download',
      backupsTitle: 'Backups', createBackup: 'World backup', createFullBackup: 'Full snapshot', noBackups: 'No backups yet.',
      download: 'Download', restore: 'Restore', del: 'Delete',
      wlAddPh: 'Player name', wlAdd: 'Whitelist +', rm: 'Remove', unban: 'Unban', ban: 'Ban', op: 'OP', deop: 'Deop',
      cancel: 'Cancel', confirm: 'Confirm', save: 'Save', saved: 'Saved.',
      propFilterPh: 'Filter keys…', propRestartHint: 'Changes apply after restarting the server.', noProps: 'No editable properties found.',
      checkUpdates: 'Check updates', checking: 'Checking…', upToDate: 'All installed content is up to date.', updatesAvail: '{n} update(s) available:', noContent: 'No plugins, mods or datapacks found.', enabled: 'Enabled', disabled: 'Disabled',
      roleAdmin: 'Admin', roleAdminRo: 'Admin • Read-only', roleViewer: 'Viewer • Read-only',
      badToken: 'That token was not accepted.', rateLimited: 'Too many failed attempts. Please wait a few minutes.', netErr: 'Could not reach the server.',
      sent: 'Command sent.', emptyConsole: 'No console output yet.', readOnlyHint: 'Read-only mode is on.',
      noFolder: 'No server folder selected for this instance.',
      start: 'Start', stop: 'Stop', forceStop: 'Force stop', restart: 'Restart', kick: 'Kick',
      confirmStop: 'Stop the server?', confirmForceStop: 'Force kill the server process immediately? Unsaved world chunks may be lost.', confirmRestart: 'Restart the server?',
      confirmKick: 'Kick {n}? Optional reason:', confirmBan: 'Ban {n}? Optional reason:', reasonPh: 'Optional reason…',
      confirmBackup: 'Create a world backup now?', confirmFullBackup: 'Create a full server snapshot ZIP now?',
      confirmRestore: 'Restore backup "{n}"? Existing world files may be overwritten.', confirmDeleteBk: 'Delete backup "{n}" permanently?',
      stopToRestore: 'Stop the server before restoring a backup.',
      actionDone: 'Done.', actionFailed: 'Action failed.' },
    vi: { title: 'Từ xa', status: 'Trạng thái', playersTitle: 'Người chơi', consoleTitle: 'Console',
      tabOverview: 'Tổng quan', tabConfig: 'Cấu hình', tabContent: 'Nội dung',
      commandTitle: 'Lệnh', commandHint: 'Một dòng', autoRefresh: 'Tự động', refresh: 'Tải lại',
      send: 'Gửi', forget: 'Quên token', gateHint: 'Dán token từ xa để tiếp tục.',
      connect: 'Kết nối', online: 'Đang online', whitelist: 'Whitelist', banned: 'Bị ban', ops: 'Ops',
      running: 'Đang chạy', stopped: 'Đã dừng', starting: 'Đang khởi động', stopping: 'Đang dừng',
      software: 'Phần mềm', java: 'Java', path: 'Thư mục', tps: 'TPS', uptime: 'Thời gian chạy', cpu: 'CPU', ram: 'RAM',
      live: 'Trực tiếp', polling: 'Đang đồng bộ', filterPh: 'Lọc log…', clear: 'Xóa',
      lvlAll: 'Tất cả', pause: 'Tạm dừng', resume: 'Tiếp tục', downloadLog: 'Tải log',
      backupsTitle: 'Sao lưu', createBackup: 'Backup world', createFullBackup: 'Full snapshot', noBackups: 'Chưa có bản sao lưu.',
      download: 'Tải về', restore: 'Phục hồi', del: 'Xoá',
      wlAddPh: 'Tên người chơi', wlAdd: 'Thêm WL', rm: 'Gỡ', unban: 'Gỡ ban', ban: 'Ban', op: 'OP', deop: 'Bỏ OP',
      cancel: 'Hủy', confirm: 'Xác nhận', save: 'Lưu', saved: 'Đã lưu.',
      propFilterPh: 'Lọc cấu hình…', propRestartHint: 'Thay đổi có hiệu lực sau khi khởi động lại server.', noProps: 'Không tìm thấy cấu hình.',
      checkUpdates: 'Kiểm tra cập nhật', checking: 'Đang kiểm tra…', upToDate: 'Tất cả mod/plugin/datapack đều mới nhất.', updatesAvail: 'Có {n} bản cập nhật:', noContent: 'Chưa cài plugin, mod hay datapack nào.', enabled: 'Bật', disabled: 'Tắt',
      roleAdmin: 'Admin', roleAdminRo: 'Admin • Chỉ đọc', roleViewer: 'Viewer • Chỉ đọc',
      badToken: 'Token không được chấp nhận.', rateLimited: 'Thử sai quá nhiều lần. Vui lòng đợi vài phút.', netErr: 'Không kết nối được server.',
      sent: 'Đã gửi lệnh.', emptyConsole: 'Chưa có output console.', readOnlyHint: 'Đang bật chế độ chỉ đọc.',
      noFolder: 'Instance này chưa chọn thư mục server.',
      start: 'Khởi động', stop: 'Dừng', forceStop: 'Buộc dừng', restart: 'Khởi động lại', kick: 'Đuổi',
      confirmStop: 'Dừng server?', confirmForceStop: 'Buộc tắt tiến trình server ngay lập tức? Dữ liệu thế giới chưa lưu có thể bị mất.', confirmRestart: 'Khởi động lại server?',
      confirmKick: 'Đuổi {n}? Lý do (tuỳ chọn):', confirmBan: 'Ban {n}? Lý do (tuỳ chọn):', reasonPh: 'Lý do tuỳ chọn…',
      confirmBackup: 'Tạo bản sao lưu thế giới ngay?', confirmFullBackup: 'Tạo bản sao lưu toàn bộ server (Full Snapshot)?',
      confirmRestore: 'Phục hồi backup "{n}"? Dữ liệu hiện tại có thể bị ghi đè.', confirmDeleteBk: 'Xoá vĩnh viễn backup "{n}"?',
      stopToRestore: 'Hãy dừng server trước khi phục hồi backup.',
      actionDone: 'Xong.', actionFailed: 'Thao tác thất bại.' },
    es: { title: 'Remoto', status: 'Estado', playersTitle: 'Jugadores', consoleTitle: 'Consola',
      tabOverview: 'Resumen', tabConfig: 'Config', tabContent: 'Contenido',
      commandTitle: 'Comando', commandHint: 'Una línea', autoRefresh: 'Auto', refresh: 'Recargar',
      send: 'Enviar', forget: 'Olvidar token', gateHint: 'Pega tu token remoto para continuar.',
      connect: 'Conectar', online: 'En línea', whitelist: 'Lista blanca', banned: 'Baneados', ops: 'Ops',
      running: 'En ejecución', stopped: 'Detenido', starting: 'Iniciando', stopping: 'Deteniendo',
      software: 'Software', java: 'Java', path: 'Carpeta', tps: 'TPS', uptime: 'Activo', cpu: 'CPU', ram: 'RAM',
      live: 'En vivo', polling: 'Sondeo', filterPh: 'Filtrar logs…', clear: 'Limpiar',
      lvlAll: 'Todo', pause: 'Pausar', resume: 'Reanudar', downloadLog: 'Descargar',
      backupsTitle: 'Copias', createBackup: 'Copia mundo', createFullBackup: 'Instantánea', noBackups: 'Sin copias aún.',
      download: 'Descargar', restore: 'Restaurar', del: 'Eliminar',
      wlAddPh: 'Nombre del jugador', wlAdd: 'Añadir WL', rm: 'Quitar', unban: 'Desbanear', ban: 'Banear', op: 'OP', deop: 'Quitar OP',
      cancel: 'Cancelar', confirm: 'Confirmar', save: 'Guardar', saved: 'Guardado.',
      propFilterPh: 'Filtrar claves…', propRestartHint: 'Los cambios se aplican al reiniciar.', noProps: 'Sin propiedades editables.',
      checkUpdates: 'Buscar actualizaciones', checking: 'Comprobando…', upToDate: 'Todo actualizado.', updatesAvail: '{n} actualización(es):', noContent: 'Sin plugins, mods o datapacks.', enabled: 'Activo', disabled: 'Inactivo',
      roleAdmin: 'Admin', roleAdminRo: 'Admin • Solo lectura', roleViewer: 'Visor • Solo lectura',
      badToken: 'Ese token no fue aceptado.', rateLimited: 'Demasiados intentos fallidos. Espera unos minutos.', netErr: 'No se pudo contactar al servidor.',
      sent: 'Comando enviado.', emptyConsole: 'Aún sin salida de consola.', readOnlyHint: 'El modo solo lectura está activo.',
      noFolder: 'Esta instancia no tiene carpeta de servidor.',
      start: 'Iniciar', stop: 'Detener', forceStop: 'Forzar cierre', restart: 'Reiniciar', kick: 'Expulsar',
      confirmStop: '¿Detener el servidor?', confirmForceStop: '¿Matar el proceso ahora? Se pueden perder datos no guardados.', confirmRestart: '¿Reiniciar el servidor?',
      confirmKick: '¿Expulsar a {n}?', confirmBan: '¿Banear a {n}?', reasonPh: 'Motivo opcional…',
      confirmBackup: '¿Crear copia de seguridad ahora?', confirmFullBackup: '¿Crear copia completa ahora?',
      confirmRestore: '¿Restaurar "{n}"?', confirmDeleteBk: '¿Eliminar copia "{n}"?',
      stopToRestore: 'Detén el servidor antes de restaurar.',
      actionDone: 'Hecho.', actionFailed: 'La acción falló.' },
    'pt-BR': { title: 'Remoto', status: 'Status', playersTitle: 'Jogadores', consoleTitle: 'Console',
      tabOverview: 'Resumo', tabConfig: 'Config', tabContent: 'Conteúdo',
      commandTitle: 'Comando', commandHint: 'Uma linha', autoRefresh: 'Auto', refresh: 'Atualizar',
      send: 'Enviar', forget: 'Esquecer token', gateHint: 'Cole seu token remoto para continuar.',
      connect: 'Conectar', online: 'Online', whitelist: 'Whitelist', banned: 'Banidos', ops: 'Ops',
      running: 'Rodando', stopped: 'Parado', starting: 'Iniciando', stopping: 'Parando',
      software: 'Software', java: 'Java', path: 'Pasta', tps: 'TPS', uptime: 'Ativo', cpu: 'CPU', ram: 'RAM',
      live: 'Ao vivo', polling: 'Sincronizando', filterPh: 'Filtrar logs…', clear: 'Limpar',
      lvlAll: 'Tudo', pause: 'Pausar', resume: 'Retomar', downloadLog: 'Baixar',
      backupsTitle: 'Backups', createBackup: 'Backup mundo', createFullBackup: 'Snapshot total', noBackups: 'Nenhum backup ainda.',
      download: 'Baixar', restore: 'Restaurar', del: 'Excluir',
      wlAddPh: 'Nome do jogador', wlAdd: 'Adicionar WL', rm: 'Remover', unban: 'Desbanir', ban: 'Banir', op: 'OP', deop: 'Remover OP',
      cancel: 'Cancelar', confirm: 'Confirmar', save: 'Salvar', saved: 'Salvo.',
      propFilterPh: 'Filtrar chaves…', propRestartHint: 'Alterações aplicam após reiniciar.', noProps: 'Nenhuma propriedade encontrada.',
      checkUpdates: 'Verificar atualizações', checking: 'Verificando…', upToDate: 'Tudo atualizado.', updatesAvail: '{n} atualização(ões):', noContent: 'Nenhum conteúdo instalado.', enabled: 'Ativo', disabled: 'Desativado',
      roleAdmin: 'Admin', roleAdminRo: 'Admin • Somente leitura', roleViewer: 'Leitor • Somente leitura',
      badToken: 'Esse token não foi aceito.', rateLimited: 'Muitas tentativas inválidas. Aguarde alguns minutos.', netErr: 'Não foi possível acessar o servidor.',
      sent: 'Comando enviado.', emptyConsole: 'Ainda sem saída do console.', readOnlyHint: 'O modo somente leitura está ativo.',
      noFolder: 'Esta instância não tem pasta de servidor.',
      start: 'Iniciar', stop: 'Parar', forceStop: 'Forçar parada', restart: 'Reiniciar', kick: 'Expulsar',
      confirmStop: 'Parar o servidor?', confirmForceStop: 'Encerrar o processo à força agora? Dados não salvos podem ser perdidos.', confirmRestart: 'Reiniciar o servidor?',
      confirmKick: 'Expulsar {n}?', confirmBan: 'Banir {n}?', reasonPh: 'Motivo opcional…',
      confirmBackup: 'Criar backup do mundo agora?', confirmFullBackup: 'Criar snapshot completo agora?',
      confirmRestore: 'Restaurar "{n}"?', confirmDeleteBk: 'Excluir backup "{n}"?',
      stopToRestore: 'Pare o servidor antes de restaurar.',
      actionDone: 'Pronto.', actionFailed: 'A ação falhou.' },
    de: { title: 'Fern', status: 'Status', playersTitle: 'Spieler', consoleTitle: 'Konsole',
      tabOverview: 'Übersicht', tabConfig: 'Konfig', tabContent: 'Inhalte',
      commandTitle: 'Befehl', commandHint: 'Eine Zeile', autoRefresh: 'Auto', refresh: 'Neu laden',
      send: 'Senden', forget: 'Token vergessen', gateHint: 'Füge dein Remote-Token ein, um fortzufahren.',
      connect: 'Verbinden', online: 'Online', whitelist: 'Whitelist', banned: 'Gebannt', ops: 'Ops',
      running: 'Läuft', stopped: 'Gestoppt', starting: 'Startet', stopping: 'Stoppt',
      software: 'Software', java: 'Java', path: 'Ordner', tps: 'TPS', uptime: 'Laufzeit', cpu: 'CPU', ram: 'RAM',
      live: 'Live', polling: 'Abruf', filterPh: 'Logs filtern…', clear: 'Leeren',
      lvlAll: 'Alle', pause: 'Pause', resume: 'Weiter', downloadLog: 'Download',
      backupsTitle: 'Backups', createBackup: 'Welt-Backup', createFullBackup: 'Vollsicherung', noBackups: 'Noch keine Backups.',
      download: 'Download', restore: 'Wiederherstellen', del: 'Löschen',
      wlAddPh: 'Spielername', wlAdd: 'WL +', rm: 'Entfernen', unban: 'Entbannen', ban: 'Bannen', op: 'OP', deop: 'Deop',
      cancel: 'Abbrechen', confirm: 'Bestätigen', save: 'Speichern', saved: 'Gespeichert.',
      propFilterPh: 'Schlüssel filtern…', propRestartHint: 'Änderungen gelten nach Neustart.', noProps: 'Keine Eigenschaften gefunden.',
      checkUpdates: 'Updates prüfen', checking: 'Prüfe…', upToDate: 'Alles aktuell.', updatesAvail: '{n} Update(s) verfügbar:', noContent: 'Keine Plugins, Mods oder Datapacks.', enabled: 'Aktiv', disabled: 'Aus',
      roleAdmin: 'Admin', roleAdminRo: 'Admin • Nur-Lesen', roleViewer: 'Viewer • Nur-Lesen',
      badToken: 'Dieses Token wurde nicht akzeptiert.', rateLimited: 'Zu viele Fehlversuche. Bitte kurz warten.', netErr: 'Server nicht erreichbar.',
      sent: 'Befehl gesendet.', emptyConsole: 'Noch keine Konsolenausgabe.', readOnlyHint: 'Der Nur-Lesen-Modus ist aktiv.',
      noFolder: 'Für diese Instanz ist kein Serverordner gewählt.',
      start: 'Starten', stop: 'Stoppen', forceStop: 'Erzwingen', restart: 'Neustart', kick: 'Kicken',
      confirmStop: 'Server stoppen?', confirmForceStop: 'Serverprozess sofort beenden? Ungespeicherte Weltdaten können verloren gehen.', confirmRestart: 'Server neu starten?',
      confirmKick: '{n} kicken?', confirmBan: '{n} bannen?', reasonPh: 'Optionaler Grund…',
      confirmBackup: 'Jetzt ein Welt-Backup erstellen?', confirmFullBackup: 'Jetzt ein vollständiges Backup erstellen?',
      confirmRestore: 'Backup "{n}" wiederherstellen?', confirmDeleteBk: 'Backup "{n}" löschen?',
      stopToRestore: 'Server vor dem Wiederherstellen stoppen.',
      actionDone: 'Erledigt.', actionFailed: 'Aktion fehlgeschlagen.' },
    ru: { title: 'Удалённо', status: 'Статус', playersTitle: 'Игроки', consoleTitle: 'Консоль',
      tabOverview: 'Обзор', tabConfig: 'Конфиг', tabContent: 'Контент',
      commandTitle: 'Команда', commandHint: 'Одна строка', autoRefresh: 'Авто', refresh: 'Обновить',
      send: 'Отправить', forget: 'Забыть токен', gateHint: 'Вставьте удалённый токен, чтобы продолжить.',
      connect: 'Подключить', online: 'Онлайн', whitelist: 'Белый список', banned: 'Забанены', ops: 'Опы',
      running: 'Работает', stopped: 'Остановлен', starting: 'Запуск', stopping: 'Остановка',
      software: 'Софт', java: 'Java', path: 'Папка', tps: 'TPS', uptime: 'Время работы', cpu: 'CPU', ram: 'RAM',
      live: 'Прямой эфир', polling: 'Опрос', filterPh: 'Фильтр логов…', clear: 'Очистить',
      lvlAll: 'Все', pause: 'Пауза', resume: 'Продолжить', downloadLog: 'Скачать',
      backupsTitle: 'Бэкапы', createBackup: 'Бэкап мира', createFullBackup: 'Полный снимок', noBackups: 'Бэкапов пока нет.',
      download: 'Скачать', restore: 'Восстановить', del: 'Удалить',
      wlAddPh: 'Имя игрока', wlAdd: 'В WL +', rm: 'Удалить', unban: 'Разбанить', ban: 'Бан', op: 'OP', deop: 'Снять OP',
      cancel: 'Отмена', confirm: 'Подтвердить', save: 'Сохранить', saved: 'Сохранено.',
      propFilterPh: 'Фильтр ключей…', propRestartHint: 'Изменения применятся после перезапуска.', noProps: 'Настройки не найдены.',
      checkUpdates: 'Проверить обновления', checking: 'Проверка…', upToDate: 'Всё актуально.', updatesAvail: 'Доступно обновлений: {n}', noContent: 'Контент не найден.', enabled: 'Вкл', disabled: 'Выкл',
      roleAdmin: 'Админ', roleAdminRo: 'Админ • Чтение', roleViewer: 'Зритель • Чтение',
      badToken: 'Этот токен не принят.', rateLimited: 'Слишком много неверных попыток. Подождите несколько минут.', netErr: 'Не удалось связаться с сервером.',
      sent: 'Команда отправлена.', emptyConsole: 'Пока нет вывода консоли.', readOnlyHint: 'Включён режим только чтения.',
      noFolder: 'Для этого сервера не выбрана папка.',
      start: 'Запустить', stop: 'Остановить', forceStop: 'Убить процесс', restart: 'Перезапустить', kick: 'Кикнуть',
      confirmStop: 'Остановить сервер?', confirmForceStop: 'Принудительно завершить процесс? Несохранённые данные мира могут быть потеряны.', confirmRestart: 'Перезапустить сервер?',
      confirmKick: 'Кикнуть {n}?', confirmBan: 'Забанить {n}?', reasonPh: 'Причина (необяз.)…',
      confirmBackup: 'Создать резервную копию мира сейчас?', confirmFullBackup: 'Создать полную копию сервера?',
      confirmRestore: 'Восстановить "{n}"?', confirmDeleteBk: 'Удалить бэкап "{n}"?',
      stopToRestore: 'Остановите сервер перед восстановлением.',
      actionDone: 'Готово.', actionFailed: 'Действие не удалось.' },
    'zh-CN': { title: '远程', status: '状态', playersTitle: '玩家', consoleTitle: '控制台',
      tabOverview: '概览', tabConfig: '配置', tabContent: '内容',
      commandTitle: '命令', commandHint: '单行', autoRefresh: '自动', refresh: '刷新',
      send: '发送', forget: '清除令牌', gateHint: '粘贴远程令牌以继续。',
      connect: '连接', online: '在线', whitelist: '白名单', banned: '封禁', ops: '管理员',
      running: '运行中', stopped: '已停止', starting: '启动中', stopping: '停止中',
      software: '软件', java: 'Java', path: '文件夹', tps: 'TPS', uptime: '运行时长', cpu: 'CPU', ram: 'RAM',
      live: '实时', polling: '轮询', filterPh: '过滤日志…', clear: '清空',
      lvlAll: '全部', pause: '暂停', resume: '继续', downloadLog: '下载',
      backupsTitle: '备份', createBackup: '世界备份', createFullBackup: '完整快照', noBackups: '暂无备份。',
      download: '下载', restore: '恢复', del: '删除',
      wlAddPh: '玩家名称', wlAdd: '加入白名单', rm: '移除', unban: '解封', ban: '封禁', op: 'OP', deop: '取消OP',
      cancel: '取消', confirm: '确认', save: '保存', saved: '已保存。',
      propFilterPh: '筛选配置项…', propRestartHint: '修改将在重启服务器后生效。', noProps: '未找到可编辑配置。',
      checkUpdates: '检查更新', checking: '检查中…', upToDate: '所有内容均为最新。', updatesAvail: '发现 {n} 个更新：', noContent: '未安装插件、模组或数据包。', enabled: '启用', disabled: '禁用',
      roleAdmin: '管理员', roleAdminRo: '管理员 • 只读', roleViewer: '只读访客',
      badToken: '该令牌未被接受。', rateLimited: '尝试失败次数过多，请稍候再试。', netErr: '无法连接到服务器。',
      sent: '命令已发送。', emptyConsole: '暂无控制台输出。', readOnlyHint: '只读模式已开启。',
      noFolder: '该实例尚未选择服务器文件夹。',
      start: '启动', stop: '停止', forceStop: '强制停止', restart: '重启', kick: '踢出',
      confirmStop: '停止服务器？', confirmForceStop: '立即强制结束服务器进程？未保存的区块数据可能会丢失。', confirmRestart: '重启服务器？',
      confirmKick: '踢出 {n}？', confirmBan: '封禁 {n}？', reasonPh: '可选原因…',
      confirmBackup: '立即创建世界备份？', confirmFullBackup: '立即创建完整服务器快照？',
      confirmRestore: '恢复备份 "{n}"？', confirmDeleteBk: '永久删除备份 "{n}"？',
      stopToRestore: '恢复备份前请先停止服务器。',
      actionDone: '已完成。', actionFailed: '操作失败。' }
  };
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const savedLang = localStorage.getItem('olRemoteLang');
  const nav = (navigator.language || 'en');
  const base = nav.toLowerCase();
  let lang = (savedLang && LOCALES[savedLang])
    ? savedLang
    : (Object.keys(LOCALES).find(k => k.toLowerCase() === base)
      || Object.keys(LOCALES).find(k => k.toLowerCase().split('-')[0] === base.split('-')[0])
      || 'en');
  const t = (k, vars) => {
    let s = (LOCALES[lang] && LOCALES[lang][k]) || LOCALES.en[k] || k;
    if (vars) for (const [vk, vv] of Object.entries(vars)) s = s.replace(`{${vk}}`, String(vv));
    return s;
  };

  function applyLocale() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    const lf = $('#logFilter'); if (lf) lf.placeholder = t('filterPh');
    const pf = $('#propFilter'); if (pf) pf.placeholder = t('propFilterPh');
    const wi = $('#wlInput'); if (wi) wi.placeholder = t('wlAddPh');
    const sel = $('#langSel'); if (sel) sel.value = lang;
    const pb = $('#pauseLogBtn'); if (pb) pb.textContent = consolePaused ? t('resume') : t('pause');
    updateStreamBadge();
    updateRoleBadge();
  }

  function buildLangSelect() {
    const sel = $('#langSel'); if (!sel) return;
    sel.innerHTML = Object.keys(LOCALES).map(k => `<option value="${k}">${k}</option>`).join('');
    sel.value = lang;
    sel.onchange = () => {
      lang = sel.value;
      localStorage.setItem('olRemoteLang', lang);
      applyLocale();
      renderAll();
    };
  }

  let token = '';
  let role = 'viewer';
  let readOnly = true;
  let activeTab = localStorage.getItem('olRemoteTab') || 'overview';
  let state = {};
  let metrics = {};
  let lastPlayers = {};
  let consoleLines = [];
  let logLevel = 'all';
  let consolePaused = false;
  let lastBackups = [];
  let lastDims = [];
  let lastProps = {};
  let dirtyProps = {};
  let lastContent = null;
  let instances = [];
  let activeInst = localStorage.getItem('olRemoteInst') || '';
  let timer = null;
  let autoInstTimer = null;
  let uptimeTimer = null;
  let sseAbort = null;
  let sseConnected = false;
  let cmdHistory = [];
  let cmdHistIdx = -1;
  try { cmdHistory = JSON.parse(sessionStorage.getItem('olRemoteCmdHist') || '[]') || []; } catch { cmdHistory = []; }

  const authHeaders = () => ({ authorization: 'Bearer ' + token });
  const withInst = (path) => path + (activeInst ? (path.includes('?') ? '&' : '?') + 'instance=' + encodeURIComponent(activeInst) : '');

  async function api(path, opts) {
    const res = await fetch(path, { ...(opts || {}), headers: { ...authHeaders(), ...((opts && opts.headers) || {}) } });
    let body = {};
    try { body = await res.json(); } catch {}
    return { status: res.status, body };
  }

  function setTab(tab) {
    if (!['overview', 'console', 'players', 'backups', 'config', 'content'].includes(tab)) tab = 'overview';
    activeTab = tab;
    localStorage.setItem('olRemoteTab', tab);
    $$('.tab-btn, .bnav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.tab-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === tab));
    if (tab === 'config' && Object.keys(lastProps).length === 0) loadProps();
    if (tab === 'content' && !lastContent) loadContent();
    if (tab === 'console') {
      const box = $('#console');
      if (box && !consolePaused) box.scrollTop = box.scrollHeight;
    }
  }
  $$('.tab-btn, .bnav-btn').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

  function updateStreamBadge() {
    const b = $('#streamBadge'); if (!b) return;
    const auto = $('#autoRefresh') ? $('#autoRefresh').checked : true;
    if (!token || $('#app').hidden || !auto) { b.hidden = true; return; }
    b.hidden = false;
    b.textContent = sseConnected ? t('live') : t('polling');
    b.className = 'stream-badge ' + (sseConnected ? 'live' : 'poll');
  }

  function updateRoleBadge() {
    const rb = $('#roleBadge'); if (!rb) return;
    if (!token || $('#app').hidden) { rb.hidden = true; return; }
    rb.hidden = false;
    if (role === 'admin' && !readOnly) {
      rb.textContent = t('roleAdmin');
      rb.className = 'pill role-pill admin';
    } else if (role === 'admin') {
      rb.textContent = t('roleAdminRo');
      rb.className = 'pill role-pill viewer';
    } else {
      rb.textContent = t('roleViewer');
      rb.className = 'pill role-pill viewer';
    }
  }

  function stopStreams() {
    if (sseAbort) { try { sseAbort.abort(); } catch {} sseAbort = null; }
    sseConnected = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (autoInstTimer) { clearInterval(autoInstTimer); autoInstTimer = null; }
    if (uptimeTimer) { clearInterval(uptimeTimer); uptimeTimer = null; }
    updateStreamBadge();
  }

  function showGate(msg) {
    $('#gate').hidden = false;
    $('#app').hidden = true;
    $('#tabBar').hidden = true;
    $('#bottomNav').hidden = true;
    const e = $('#gateErr');
    if (msg) { e.hidden = false; e.textContent = msg; } else { e.hidden = true; }
    $('#tokenInput').value = '';
    stopStreams();
    updateRoleBadge();
  }

  async function connect() {
    const cfg = await api('/ui/config');
    if (cfg.status === 429) return showGate(t('rateLimited'));
    if (cfg.status === 401) return showGate(t('badToken'));
    if (cfg.status !== 200) return showGate(t('netErr'));
    const data = (cfg.body && cfg.body.data) || {};
    readOnly = data.readOnly !== false;
    role = data.role === 'admin' ? 'admin' : 'viewer';
    $('#gate').hidden = true;
    $('#app').hidden = false;
    $('#tabBar').hidden = false;
    $('#bottomNav').hidden = false;
    updateRoleBadge();
    setTab(activeTab);
    await refreshInstances();
    await loadAll();
    startAuto();
  }

  async function refreshInstances() {
    try {
      const inst = await api('/instances');
      if (inst.status === 200) instances = (inst.body && inst.body.data && inst.body.data.instances) || [];
    } catch {}
    if (instances.length && !instances.some(i => i.id === activeInst)) {
      activeInst = instances[0].id;
      localStorage.setItem('olRemoteInst', activeInst);
    }
    renderInstancePicker();
  }

  function renderInstancePicker() {
    let picker = $('#instPicker');
    if (!picker) {
      picker = document.createElement('select');
      picker.id = 'instPicker'; picker.className = 'sel'; picker.setAttribute('aria-label', 'Active server instance');
      const right = document.querySelector('.top-right');
      if (right) right.insertBefore(picker, right.firstChild);
      picker.onchange = () => {
        activeInst = picker.value;
        localStorage.setItem('olRemoteInst', activeInst);
        consoleLines = [];
        lastProps = {}; dirtyProps = {}; lastContent = null;
        loadAll();
        if (activeTab === 'config') loadProps();
        if (activeTab === 'content') loadContent();
        restartSse();
      };
    }
    picker.hidden = instances.length < 2;
    if (instances.length < 2) return;
    picker.innerHTML = instances.map(i => `<option value="${esc(i.id)}">${esc(i.name || i.id)}</option>`).join('');
    picker.value = activeInst;
  }

  async function loadAll() {
    const st = await api(withInst('/status'));
    if (st.status === 429) return showGate(t('rateLimited'));
    if (st.status === 401) return showGate(t('badToken'));
    if (st.status !== 200) return;
    state = (st.body && st.body.data && st.body.data.result) || {};
    renderStatus(); updateCmdCard();
    if (!state.serverPath) {
      lastPlayers = {}; consoleLines = []; lastBackups = []; lastDims = [];
      renderPlayers({});
      renderConsole({ lines: [], emptyHint: t('noFolder') });
      renderMetrics({});
      renderBackups([]);
      return;
    }
    const [pl, co, mt, bk] = await Promise.all([
      api(withInst('/players')),
      api(withInst('/console?lines=250')),
      api(withInst('/metrics')),
      api(withInst('/backups')),
    ]);
    if (pl.status === 200) { lastPlayers = (pl.body && pl.body.data && pl.body.data.result) || {}; renderPlayers(lastPlayers); }
    if (co.status === 200) {
      const res = (co.body && co.body.data && co.body.data.result) || {};
      consoleLines = Array.isArray(res.lines) ? res.lines : [];
      renderConsole({ lines: consoleLines });
    }
    if (mt.status === 200) { metrics = (mt.body && mt.body.data && mt.body.data.result) || {}; renderMetrics(metrics); }
    applyBackupsResponse(bk);
  }

  function applyBackupsResponse(bk) {
    if (!bk || bk.status !== 200) return;
    const r = (bk.body && bk.body.data && bk.body.data.result) || {};
    lastBackups = r.backups || [];
    lastDims = r.dimensions || [];
    renderBackups(lastBackups, lastDims);
  }

  async function loadProps() {
    const box = $('#propsList'); if (!box) return;
    if (!state.serverPath) { box.innerHTML = `<p class="muted">${esc(t('noFolder'))}</p>`; return; }
    const r = await api(withInst('/properties'));
    if (r.status !== 200) { box.innerHTML = `<p class="muted">${esc(t('noProps'))}</p>`; return; }
    const res = (r.body && r.body.data && r.body.data.result) || {};
    lastProps = res.properties || res || {};
    dirtyProps = {};
    renderProps();
  }

  function renderProps() {
    const box = $('#propsList'); if (!box) return;
    const hint = $('#propHint'); if (hint) hint.hidden = readOnly;
    const saveBtn = $('#savePropsBtn');
    if (saveBtn) {
      saveBtn.hidden = readOnly;
      saveBtn.disabled = Object.keys(dirtyProps).length === 0;
    }
    const entries = Object.entries(lastProps).filter(([k]) => !/password|secret|token|key/i.test(k));
    const q = ($('#propFilter') ? $('#propFilter').value : '').trim().toLowerCase();
    const filtered = q ? entries.filter(([k, v]) => k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q)) : entries;
    if (!filtered.length) {
      box.innerHTML = `<p class="muted">${esc(t('noProps'))}</p>`;
      return;
    }
    box.innerHTML = filtered.slice(0, 120).map(([k, v]) => {
      const val = dirtyProps[k] !== undefined ? dirtyProps[k] : String(v == null ? '' : v);
      const isDirty = dirtyProps[k] !== undefined;
      return `<div class="prop-row${isDirty ? ' dirty' : ''}"><label class="prop-key" for="p_${esc(k)}">${esc(k)}</label><input class="field prop-val" id="p_${esc(k)}" data-prop-key="${esc(k)}" value="${esc(val)}" ${readOnly ? 'readonly' : ''} spellcheck="false"></div>`;
    }).join('');
  }

  async function loadContent() {
    const box = $('#contentList'); if (!box) return;
    if (!state.serverPath) { box.innerHTML = `<p class="muted">${esc(t('noFolder'))}</p>`; return; }
    const r = await api(withInst('/content'));
    if (r.status !== 200) { box.innerHTML = `<p class="muted">${esc(t('noContent'))}</p>`; return; }
    lastContent = (r.body && r.body.data && r.body.data.result) || {};
    renderContent();
  }

  function renderContent() {
    const box = $('#contentList'); if (!box) return;
    if (!lastContent) return;
    const groups = [
      ['Plugins', lastContent.plugins || []],
      ['Mods', lastContent.mods || []],
      ['Datapacks', lastContent.datapacks || []],
    ].filter(([, list]) => list.length > 0);
    if (!groups.length) {
      box.innerHTML = `<p class="muted">${esc(t('noContent'))}</p>`;
      return;
    }
    box.innerHTML = groups.map(([label, list]) => {
      const rows = list.map(it => {
        const rawName = typeof it === 'string' ? it : (it.name || it.file || '');
        const isDisabled = typeof it === 'string' ? /\.(disabled|deactivated)$/i.test(rawName) : (it.enabled === false);
        const en = !isDisabled;
        const nm = rawName.replace(/\.(disabled|deactivated)$/i, '');
        return `<div class="content-row${en ? '' : ' disabled'}"><span>${esc(nm)}</span><span class="pill${en ? ' on' : ''}">${esc(en ? t('enabled') : t('disabled'))}</span></div>`;
      }).join('');
      return `<div><div class="content-group-title">${esc(label)} (${list.length})</div><div class="content-rows">${rows}</div></div>`;
    }).join('');
  }

  function fmtUptime(startedAt) {
    if (!startedAt) return '—';
    const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}h ${m}m ${s}s` : (m ? `${m}m ${s}s` : `${s}s`);
  }

  function renderStatus() {
    const running = !!state.running;
    const pill = $('#statePill');
    const label = { starting: t('starting'), running: t('running'), stopping: t('stopping'), stopped: t('stopped') }[state.status || (running ? 'running' : 'stopped')] || t('stopped');
    pill.textContent = label;
    pill.className = 'pill' + (state.status === 'running' || running ? ' on' : '');
    const dot = $('#statusDot');
    dot.className = 'dot ' + (state.status === 'running' || running ? 'on' : 'off');
    const sw = state.software || state.jar || state.nativeBinary || '';
    const isNative = sw === 'pumpkin' || sw === 'horizon';
    const rows = [
      [t('software'), sw],
      [t('java'), isNative ? 'Native Rust Engine' : ((state.java && state.java.version) || (state.javaRequired ? ('needs ' + state.javaRequired) : ''))],
      [t('path'), state.serverPath || '']
    ];
    $('#statusKv').innerHTML = rows.filter(r => r[1]).map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('');
  }

  function drawSparkline(svgId, values, maxVal, color) {
    const svg = $(svgId); if (!svg) return;
    const pts = values.filter(v => typeof v === 'number' && Number.isFinite(v));
    if (pts.length < 2) {
      svg.innerHTML = `<line x1="0" y1="38" x2="180" y2="38" stroke="#242830" stroke-width="1"/>`;
      return;
    }
    const ceiling = Math.max(maxVal || 1, ...pts);
    const coords = pts.map((v, idx) => {
      const x = (idx / (pts.length - 1)) * 180;
      const y = 40 - Math.max(0, Math.min(1, v / ceiling)) * 34;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const poly = coords.join(' ');
    const fill = `0,42 ${poly} 180,42`;
    svg.innerHTML = `<polygon points="${fill}" fill="${color}" fill-opacity="0.14"/><polyline points="${poly}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;
  }

  function renderMetrics(m) {
    const bar = $('#metricsBar'); if (!bar) return;
    const isUp = !!(state.running || m.running);
    bar.hidden = !state.serverPath;
    $('#mTps').textContent = (isUp && m.tps != null) ? Number(m.tps).toFixed(1) : '—';
    $('#mCpu').textContent = (isUp && m.cpu != null) ? `${Math.round(m.cpu)}%` : '—';
    $('#mUptime').textContent = (isUp && m.startedAt) ? fmtUptime(m.startedAt) : '—';
    const maxMb = Number(m.memoryMaxMb) || 0;
    const usedMb = (isUp && m.ram != null) ? Number(m.ram) : 0;
    $('#mRam').textContent = isUp && m.ram != null ? (maxMb ? `${Math.round(usedMb)} / ${Math.round(maxMb)} MB` : `${Math.round(usedMb)} MB`) : '—';
    const pct = (isUp && maxMb > 0) ? Math.min(100, Math.round((usedMb / maxMb) * 100)) : 0;
    $('#mRamFill').style.width = `${pct}%`;

    const sg = $('#sparkGrid');
    const hist = Array.isArray(m.history) ? m.history : [];
    if (sg) {
      sg.hidden = !state.serverPath || (!isUp && hist.length < 2);
      if (!sg.hidden) {
        $('#sparkTpsNow').textContent = (isUp && m.tps != null) ? Number(m.tps).toFixed(1) : '—';
        $('#sparkCpuNow').textContent = (isUp && m.cpu != null) ? `${Math.round(m.cpu)}%` : '—';
        $('#sparkRamNow').textContent = (isUp && m.ram != null) ? `${Math.round(usedMb)} MB` : '—';
        drawSparkline('#sparkTps', hist.map(h => h.tps), 20, '#22C55E');
        drawSparkline('#sparkCpu', hist.map(h => h.cpu), 100, '#8FB8FF');
        drawSparkline('#sparkRam', hist.map(h => h.ram), maxMb || 1024, '#FFC857');
      }
    }
  }

  function renderPlayers(p) {
    const groups = [['online', t('online')], ['ops', t('ops')], ['whitelist', t('whitelist')], ['banned', t('banned')]];
    const onlineCnt = (p.online || []).length;
    $('#playerCount').textContent = onlineCnt;
    if ($('#playerCountInline')) $('#playerCountInline').textContent = `${onlineCnt} ${t('online')}`;
    const opSet = new Set((p.ops || []).map(x => String(typeof x === 'string' ? x : (x.name || '')).toLowerCase()));
    const html = groups.map(([key, label]) => {
      const list = Array.isArray(p[key]) ? p[key] : [];
      if (!list.length) return '';
      const rows = list.map(x => {
        const nm = typeof x === 'string' ? x : (x.name || '');
        if (!nm) return '';
        let btns = '';
        if (!readOnly) {
          if (key === 'online') {
            const isOp = opSet.has(nm.toLowerCase());
            btns = `
              <select class="sel pl-gm" data-gm-player="${esc(nm)}" aria-label="Gamemode for ${esc(nm)}">
                <option value="">Mode…</option>
                <option value="survival">Survival</option>
                <option value="creative">Creative</option>
                <option value="adventure">Adventure</option>
                <option value="spectator">Spectator</option>
              </select>
              <button class="pl-act" data-act="${isOp ? 'deop' : 'op'}" data-name="${esc(nm)}">${esc(isOp ? t('deop') : t('op'))}</button>
              <button class="pl-act danger" data-act="kick" data-name="${esc(nm)}">${esc(t('kick'))}</button>
              <button class="pl-act danger" data-act="ban" data-name="${esc(nm)}">${esc(t('ban'))}</button>`;
          } else if (key === 'ops') {
            btns = `<button class="pl-act" data-act="deop" data-name="${esc(nm)}">${esc(t('deop'))}</button>`;
          } else if (key === 'whitelist') {
            btns = `<button class="pl-act danger" data-act="whitelist_remove" data-name="${esc(nm)}">${esc(t('rm'))}</button>`;
          } else if (key === 'banned') {
            btns = `<button class="pl-act" data-act="unban" data-name="${esc(nm)}">${esc(t('unban'))}</button>`;
          }
        }
        return `<div class="pl-row"><span class="pl-name">${esc(nm)}</span><span class="pl-acts">${btns}</span></div>`;
      }).join('');
      return `<div class="pl-group"><b>${esc(label)} (${list.length})</b><div class="pl-list">${rows}</div></div>`;
    }).join('');
    $('#players').innerHTML = html || `<p class="muted">-</p>`;
  }

  function classifyLine(s) {
    if (/\b(ERROR|FATAL|Exception)\b/i.test(s)) return 'error';
    if (/\bWARN(ING)?\b/i.test(s)) return 'warn';
    return 'info';
  }

  function renderConsole(c) {
    const box = $('#console'); if (!box) return;
    const lines = Array.isArray(c && c.lines) ? c.lines : consoleLines;
    const q = ($('#logFilter') ? $('#logFilter').value : '').trim().toLowerCase();
    const filtered = lines.filter(l => {
      const s = String(l);
      if (logLevel !== 'all' && classifyLine(s) !== logLevel) return false;
      if (q && !s.toLowerCase().includes(q)) return false;
      return true;
    });
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 12;
    if (!filtered.length) {
      box.textContent = (c && c.emptyHint) || t('emptyConsole');
      return;
    }
    box.innerHTML = filtered.map(line => {
      const s = String(line);
      const lvl = classifyLine(s);
      let cls = 'con-line';
      if (lvl === 'error') cls += ' con-err';
      else if (lvl === 'warn') cls += ' con-warn';
      else if (/^\[Observer\]/i.test(s)) cls += ' con-info';
      return `<span class="${cls}">${esc(s)}</span>`;
    }).join('');
    if (atBottom && !consolePaused) box.scrollTop = box.scrollHeight;
  }

  function renderBackups(list, dims) {
    const dStrip = $('#dimsStrip');
    if (dStrip) {
      const dList = Array.isArray(dims) ? dims : lastDims;
      dStrip.hidden = !dList.length;
      dStrip.innerHTML = dList.map(d => `<span class="dim-pill">${esc(d.label || d.key || d.dir)}${d.chunkFormat && d.chunkFormat !== 'unknown' ? ` · ${esc(d.chunkFormat)}` : ''}</span>`).join('');
    }
    const box = $('#backupsList'); if (!box) return;
    if (!Array.isArray(list) || !list.length) {
      box.innerHTML = `<p class="muted" style="margin:8px 0">${esc(t('noBackups'))}</p>`;
      return;
    }
    box.innerHTML = list.slice(0, 20).map(b => {
      const sz = b.size ? `${(b.size / (1024 * 1024)).toFixed(1)} MB` : '';
      const dt = b.mtime ? new Date(b.mtime).toLocaleString() : '';
      const isRunning = !!state.running;
      const adminBtns = !readOnly ? `
        <button class="btn btn-sm" type="button" data-bk-act="restore" data-bk-name="${esc(b.name)}" ${isRunning ? `disabled title="${esc(t('stopToRestore'))}"` : ''}>${esc(t('restore'))}</button>
        <button class="btn danger btn-sm" type="button" data-bk-act="delete" data-bk-name="${esc(b.name)}">${esc(t('del'))}</button>` : '';
      return `<div class="bk-row">
        <div class="bk-info"><code>${esc(b.name)}</code><span class="bk-meta">${esc([sz, dt].filter(Boolean).join(' • '))}</span></div>
        <div class="bk-acts">
          <button class="btn btn-sm" type="button" data-bk-act="download" data-bk-name="${esc(b.name)}">${esc(t('download'))}</button>
          ${adminBtns}
        </div>
      </div>`;
    }).join('');
  }

  function renderAll() {
    renderStatus();
    renderMetrics(metrics);
    renderPlayers(lastPlayers);
    renderConsole({ lines: consoleLines });
    renderBackups(lastBackups, lastDims);
    if (Object.keys(lastProps).length) renderProps();
    if (lastContent) renderContent();
  }

  function updateCmdCard() {
    $('#cmdCard').hidden = readOnly;
    $('#actions').hidden = readOnly;
    if ($('#wlForm')) $('#wlForm').hidden = readOnly;
    if ($('#createBackupBtn')) $('#createBackupBtn').hidden = readOnly;
    if ($('#createFullBackupBtn')) $('#createFullBackupBtn').hidden = readOnly;
    if ($('#savePropsBtn')) $('#savePropsBtn').hidden = readOnly;
    if ($('#propHint')) $('#propHint').hidden = readOnly;
  }

  let toastTimer = null;
  function toast(msg, kind) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.textContent = String(msg);
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
  }
  const errText = (body) => {
    const d = (body && body.data) || {};
    return (d && d.error) || (body && body.error) || t('actionFailed');
  };

  function confirmAction(msg, opts) {
    if (!msg) return Promise.resolve(opts && opts.prompt ? { ok: true, value: '' } : true);
    const dlg = $('#confirmDlg');
    if (!dlg) return Promise.resolve(opts && opts.prompt ? { ok: window.confirm(msg), value: '' } : window.confirm(msg));
    const prevFocus = document.activeElement;
    $('#confirmMsg').textContent = msg;
    const inp = $('#confirmInput');
    const isPrompt = !!(opts && opts.prompt);
    if (inp) {
      inp.hidden = !isPrompt;
      inp.value = '';
      inp.placeholder = (opts && opts.placeholder) || '';
    }
    dlg.hidden = false;
    (isPrompt && inp ? inp : $('#confirmOk')).focus();
    return new Promise(resolve => {
      const close = (ok) => {
        const value = inp ? inp.value.trim() : '';
        dlg.hidden = true;
        document.removeEventListener('keydown', onKey);
        dlg.onclick = null;
        try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch {}
        resolve(isPrompt ? { ok, value } : ok);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') close(false);
        else if (e.key === 'Enter' && isPrompt) { e.preventDefault(); close(true); }
      };
      dlg.onclick = (e) => { if (e.target === dlg) close(false); };
      $('#confirmOk').onclick = () => close(true);
      $('#confirmCancel').onclick = () => close(false);
      document.addEventListener('keydown', onKey);
    });
  }

  function handleForbidden() {
    readOnly = true;
    updateRoleBadge();
    updateCmdCard();
    renderPlayers(lastPlayers);
    renderBackups(lastBackups, lastDims);
    toast(t('readOnlyHint'), 'err');
  }

  async function runAction(action, payload, confirmMsg) {
    if (confirmMsg && !(await confirmAction(confirmMsg))) return;
    const bodyObj = typeof payload === 'string'
      ? { action, name: payload, instance: activeInst }
      : { action, ...(payload || {}), instance: activeInst };
    const r = await api('/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj) });
    if (r.status === 403) { handleForbidden(); return; }
    const inner = (r.body && r.body.data) || {};
    if (r.status !== 200 || inner.ok === false) { toast(errText(r.body), 'err'); return; }
    toast(t('actionDone'), 'ok');
    loadAll();
  }

  async function downloadWithAuth(url, filename) {
    try {
      const res = await fetch(url, { headers: authHeaders() });
      if (!res.ok) { toast(t('actionFailed'), 'err'); return; }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    } catch { toast(t('netErr'), 'err'); }
  }

  async function startSse() {
    if (sseAbort) { try { sseAbort.abort(); } catch {} sseAbort = null; }
    if (!$('#autoRefresh') || !$('#autoRefresh').checked || !token || $('#app').hidden) return;
    const ac = new AbortController();
    sseAbort = ac;
    try {
      const res = await fetch(withInst('/events'), { headers: authHeaders(), signal: ac.signal });
      if (res.status === 401) { showGate(t('badToken')); return; }
      if (!res.ok || !res.body) throw new Error('SSE unavailable');
      sseConnected = true;
      updateStreamBadge();
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let evName = 'message';
      let evData = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const l of lines) {
          if (!l) {
            if (evData) handleSseEvent(evName, evData);
            evName = 'message'; evData = '';
          } else if (l.startsWith('event:')) evName = l.slice(6).trim();
          else if (l.startsWith('data:')) evData += (evData ? '\n' : '') + l.slice(5).trim();
        }
      }
    } catch {}
    sseConnected = false;
    updateStreamBadge();
  }

  async function syncMeta() {
    if (!state.serverPath) return;
    const [pl, bk] = await Promise.all([api(withInst('/players')), api(withInst('/backups'))]);
    if (pl.status === 200) { lastPlayers = (pl.body && pl.body.data && pl.body.data.result) || {}; renderPlayers(lastPlayers); }
    applyBackupsResponse(bk);
  }

  function handleSseEvent(type, raw) {
    let p; try { p = JSON.parse(raw); } catch { return; }
    if (type === 'log' && p.text != null) {
      const clean = String(p.text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/§./g, '');
      const line = p.time ? `[${p.time}] ${clean}` : clean;
      consoleLines.push(line);
      if (consoleLines.length > 600) consoleLines.shift();
      renderConsole({ lines: consoleLines });
    } else if (type === 'state') {
      state.status = p.status; state.running = !!p.running;
      metrics.running = !!p.running;
      if (!p.running) metrics.startedAt = 0;
      else if (p.startedAt !== undefined) metrics.startedAt = p.startedAt;
      renderStatus(); renderMetrics(metrics); renderBackups(lastBackups, lastDims);
      if (!p.running) syncMeta();
    } else if (type === 'metrics') {
      const prevCount = Array.isArray(lastPlayers.online) ? lastPlayers.online.length : -1;
      const hist = Array.isArray(metrics.history) ? metrics.history.slice(-19) : [];
      hist.push({ tps: p.tps ?? null, cpu: p.cpu ?? null, ram: p.ram ?? null });
      metrics = { ...metrics, ...p, history: hist };
      renderMetrics(metrics);
      if (typeof p.players === 'number' && p.players !== prevCount) syncMeta();
    }
  }

  function restartSse() {
    sseConnected = false;
    updateStreamBadge();
    if ($('#autoRefresh') && $('#autoRefresh').checked) startSse();
  }

  function startAuto() {
    stopStreams();
    startSse();
    let tick = 0;
    timer = setInterval(() => {
      if (document.hidden || !$('#autoRefresh').checked) return;
      tick++;
      if (!sseConnected) {
        loadAll();
        if (tick % 3 === 0) startSse();
      } else if (tick % 3 === 0) {
        syncMeta();
      }
    }, 4000);
    autoInstTimer = setInterval(() => { if (!document.hidden) refreshInstances(); }, 15000);
    uptimeTimer = setInterval(() => {
      if (!document.hidden && state.running && metrics.startedAt && $('#mUptime')) {
        $('#mUptime').textContent = fmtUptime(metrics.startedAt);
      }
    }, 1000);
  }

  // Bootstrap: accept #token=... from QR scan and immediately strip from URL history!
  buildLangSelect();
  applyLocale();
  try {
    const hash = location.hash || '';
    const m = hash.match(/[#&]token=([^&]+)/);
    if (m && m[1]) {
      const tok = decodeURIComponent(m[1]).trim();
      if (tok) localStorage.setItem('olRemoteToken', tok);
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch {}
  const saved = localStorage.getItem('olRemoteToken');
  if (saved) { token = saved; connect(); } else { showGate(); }

  $('#gateForm').onsubmit = (e) => {
    e.preventDefault();
    token = $('#tokenInput').value.trim();
    if (!token) return;
    localStorage.setItem('olRemoteToken', token);
    connect();
  };
  $('#forgetBtn').onclick = () => {
    localStorage.removeItem('olRemoteToken');
    localStorage.removeItem('olRemoteInst');
    try { sessionStorage.removeItem('olRemoteCmdHist'); } catch {}
    token = '';
    cmdHistory = [];
    cmdHistIdx = -1;
    consoleLines = [];
    showGate();
    const box = $('#console'); if (box) box.textContent = '';
  };
  $('#refreshBtn').onclick = () => loadAll();
  $('#autoRefresh').onchange = () => {
    if ($('#autoRefresh').checked) startSse();
    else { if (sseAbort) try { sseAbort.abort(); } catch {} sseConnected = false; updateStreamBadge(); }
  };
  $('#logLevelChips')?.addEventListener('click', (e) => {
    const c = e.target.closest('[data-lvl]'); if (!c) return;
    logLevel = c.dataset.lvl || 'all';
    $$('#logLevelChips .chip').forEach(b => b.classList.toggle('active', b === c));
    renderConsole({ lines: consoleLines });
  });
  $('#pauseLogBtn')?.addEventListener('click', () => {
    consolePaused = !consolePaused;
    const btn = $('#pauseLogBtn');
    btn.textContent = consolePaused ? t('resume') : t('pause');
    btn.classList.toggle('active-toggle', consolePaused);
    if (!consolePaused) {
      const box = $('#console'); if (box) box.scrollTop = box.scrollHeight;
    }
  });
  $('#downloadLogBtn')?.addEventListener('click', () => downloadWithAuth(withInst('/console/download'), 'server-console.txt'));
  $('#logFilter')?.addEventListener('input', () => renderConsole({ lines: consoleLines }));
  $('#clearLogBtn')?.addEventListener('click', () => { consoleLines = []; renderConsole({ lines: [] }); });
  $('#actStart').onclick = () => runAction('start');
  $('#actStop').onclick = () => runAction('stop', '', t('confirmStop'));
  $('#actForceStop')?.addEventListener('click', () => runAction('force_stop', '', t('confirmForceStop')));
  $('#actRestart').onclick = () => runAction('restart', '', t('confirmRestart'));
  $('#createBackupBtn')?.addEventListener('click', () => runAction('backup', '', t('confirmBackup')));
  $('#createFullBackupBtn')?.addEventListener('click', () => runAction('backup_full', '', t('confirmFullBackup')));
  $('#backupsList')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bk-act]'); if (!b) return;
    const act = b.dataset.bkAct, name = b.dataset.bkName;
    if (act === 'download') {
      downloadWithAuth(withInst(`/backups/download?name=${encodeURIComponent(name)}`), name);
    } else if (act === 'restore') {
      runAction('backup_restore', { name }, t('confirmRestore', { n: name }));
    } else if (act === 'delete') {
      runAction('backup_delete', { name }, t('confirmDeleteBk', { n: name }));
    }
  });
  $('#wlForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#wlInput');
    const name = inp.value.trim();
    if (!name) return;
    inp.value = '';
    runAction('whitelist_add', name);
  });
  $('#players').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, name = b.dataset.name;
    if (act === 'kick' || act === 'ban') {
      const msg = act === 'kick' ? t('confirmKick', { n: name }) : t('confirmBan', { n: name });
      const res = await confirmAction(msg, { prompt: true, placeholder: t('reasonPh') });
      if (!res || !res.ok) return;
      runAction(act, { name, reason: res.value });
      return;
    }
    runAction(act, name);
  });
  $('#players').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-gm-player]'); if (!sel || !sel.value) return;
    const name = sel.dataset.gmPlayer, mode = sel.value;
    sel.value = '';
    runAction('gamemode', { name, mode });
  });
  $('#propFilter')?.addEventListener('input', () => renderProps());
  $('#reloadPropsBtn')?.addEventListener('click', () => loadProps());
  $('#propsList')?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-prop-key]'); if (!inp || readOnly) return;
    const k = inp.dataset.propKey;
    if (String(lastProps[k] ?? '') === inp.value) delete dirtyProps[k];
    else dirtyProps[k] = inp.value;
    inp.closest('.prop-row')?.classList.toggle('dirty', dirtyProps[k] !== undefined);
    const sb = $('#savePropsBtn'); if (sb) sb.disabled = Object.keys(dirtyProps).length === 0;
  });
  $('#savePropsBtn')?.addEventListener('click', async () => {
    const keys = Object.keys(dirtyProps);
    if (!keys.length) return;
    const r = await api('/properties', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instance: activeInst, changes: dirtyProps }) });
    if (r.status === 403) { handleForbidden(); return; }
    const inner = (r.body && r.body.data) || {};
    if (r.status !== 200 || inner.ok === false) { toast(errText(r.body), 'err'); return; }
    toast(t('saved'), 'ok');
    loadProps();
  });
  $('#reloadContentBtn')?.addEventListener('click', () => loadContent());
  $('#checkUpdatesBtn')?.addEventListener('click', async () => {
    const box = $('#contentUpdatesBox'); if (!box) return;
    box.hidden = false; box.textContent = t('checking');
    const r = await api(withInst('/content/updates'));
    if (r.status !== 200) { box.textContent = errText(r.body); return; }
    const res = (r.body && r.body.data && r.body.data.result) || {};
    const list = Array.isArray(res.updates) ? res.updates : (Array.isArray(res.items) ? res.items.filter(x => x.status === 'update') : []);
    if (!list.length) {
      box.textContent = t('upToDate');
    } else {
      const itemsHtml = list.map(u => `<div>• <b>${esc(u.name || u.file)}</b> ${esc(u.current || '')} → <b>${esc(u.latest || u.version || '')}</b></div>`).join('');
      box.innerHTML = `<b>${esc(t('updatesAvail', { n: list.length }))}</b>${itemsHtml}`;
    }
  });
  $('#cmdInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && cmdHistory.length) {
      e.preventDefault();
      cmdHistIdx = Math.min(cmdHistory.length - 1, cmdHistIdx + 1);
      $('#cmdInput').value = cmdHistory[cmdHistIdx];
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      cmdHistIdx = Math.max(-1, cmdHistIdx - 1);
      $('#cmdInput').value = cmdHistIdx >= 0 ? cmdHistory[cmdHistIdx] : '';
    }
  });
  $('#cmdForm').onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('#cmdInput');
    const cmd = inp.value.trim();
    if (!cmd) return;
    if (cmdHistory[0] !== cmd) {
      cmdHistory.unshift(cmd);
      if (cmdHistory.length > 50) cmdHistory.pop();
      try { sessionStorage.setItem('olRemoteCmdHist', JSON.stringify(cmdHistory)); } catch {}
    }
    cmdHistIdx = -1;
    inp.value = '';
    const r = await api('/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command: cmd, instance: activeInst }) });
    if (r.status === 403) { handleForbidden(); return; }
    const inner = (r.body && r.body.data) || {};
    if (r.status !== 200 || inner.ok === false) { toast(errText(r.body), 'err'); return; }
    toast(t('sent'), 'ok');
    setTimeout(() => { if (!sseConnected) loadAll(); }, 500);
  };
})();
