(function (global) {
  const PAGE_W = 210;
  const MARGIN = 14;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const NUM_COLS = 3;
  const COL_GAP = 4;
  const COL_W = (CONTENT_W - COL_GAP * (NUM_COLS - 1)) / NUM_COLS;
  const COL_HEIGHT = 159;
  const CAT_BOX_H = 6;
  const CAT_INCREMENT = 9.5;
  const ITEM_INCREMENT = 5.6;
  const ITEM_LINE_HEIGHT = 3.1;
  const MIN_OBS_H = 12;
  const MAX_OBS_H = 18;

  function envolverEntradas(doc, entradas, anchoMm) {
    const resultado = [];
    entradas.forEach((entrada) => {
      const partes = doc.splitTextToSize(entrada, anchoMm);
      if (Array.isArray(partes)) {
        partes.forEach((parte) => {
          const limpia = String(parte ?? '').trimEnd();
          if (limpia) resultado.push(limpia);
        });
      } else if (partes) {
        resultado.push(String(partes));
      }
    });
    return resultado;
  }

  function dibujarBloqueNotas(doc, sec, data, obsY) {
    const obsTexto = String(sec.observacion || data.observaciones?.[sec.id] || '').trim() || 'Sin observaciones';
    const entradas = obsTexto.split(/\r?\n/).map((linea) => linea.trim()).filter(Boolean);
    const anchoTotal = CONTENT_W - 6;
    const titulo = 'NOTAS ' + (sec.titulo || '') + ':';

    // Nivel 1: 1 columna estándar (hasta 3 líneas en 7.5pt)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const linesUnaCol = envolverEntradas(doc, entradas, anchoTotal);

    if (linesUnaCol.length <= 3) {
      const startY = obsY + 8.8;
      const lineStep = 3.2;
      const obsH = Math.min(MAX_OBS_H, Math.max(MIN_OBS_H, 8.8 + Math.max(0, linesUnaCol.length - 1) * lineStep + 2.4));
      doc.setFillColor(255, 247, 237);
      doc.setDrawColor(253, 186, 116);
      doc.setLineWidth(0.3);
      doc.rect(MARGIN, obsY, CONTENT_W, obsH, 'FD');
      doc.setTextColor(154, 52, 18);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.text(titulo, MARGIN + 3, obsY + 4.4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      linesUnaCol.forEach((linea, idx) => {
        doc.text(linea, MARGIN + 3, startY + idx * lineStep);
      });
      return;
    }

    // Nivel 2: 2 columnas compactas dentro del rectángulo de MAX_OBS_H (hasta 8 líneas en 6.8pt)
    const obsH = MAX_OBS_H;
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(253, 186, 116);
    doc.setLineWidth(0.3);
    doc.rect(MARGIN, obsY, CONTENT_W, obsH, 'FD');
    doc.setTextColor(154, 52, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text(titulo, MARGIN + 3, obsY + 4.3);

    const colGap = 4;
    const colW = (anchoTotal - colGap) / 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    const linesDosCol = envolverEntradas(doc, entradas, colW);

    if (linesDosCol.length <= 8) {
      const startY = obsY + 7.9;
      const lineStep = 2.65;
      const mid = Math.ceil(linesDosCol.length / 2);
      const izq = linesDosCol.slice(0, mid);
      const der = linesDosCol.slice(mid);
      izq.forEach((linea, idx) => {
        doc.text(linea, MARGIN + 3, startY + idx * lineStep);
      });
      der.forEach((linea, idx) => {
        doc.text(linea, MARGIN + 3 + colW + colGap, startY + idx * lineStep);
      });
      return;
    }

    // Nivel 3: texto continuo con " · " y fuente compacta con tope estricto dentro de MAX_OBS_H
    const textoContinuo = entradas.join(' · ');
    doc.setFontSize(6.5);
    let linesContinuo = envolverEntradas(doc, [textoContinuo], anchoTotal);
    let fontSize = 6.5;
    let startY = obsY + 7.7;
    let lineStep = 2.45;
    let maxRows = 4;

    if (linesContinuo.length > maxRows) {
      fontSize = 6.0;
      startY = obsY + 7.4;
      lineStep = 2.25;
      maxRows = 5;
      doc.setFontSize(fontSize);
      linesContinuo = envolverEntradas(doc, [textoContinuo], anchoTotal);
    }

    if (linesContinuo.length > maxRows) {
      linesContinuo = linesContinuo.slice(0, maxRows);
      const ultima = linesContinuo[maxRows - 1];
      linesContinuo[maxRows - 1] = ultima.length > 3 ? `${ultima.slice(0, -1).trimEnd()}…` : `${ultima}…`;
    }

    doc.setFontSize(fontSize);
    linesContinuo.forEach((linea, idx) => {
      doc.text(linea, MARGIN + 3, startY + idx * lineStep);
    });
  }

  function firmaValida(img) {
    return typeof img === 'string'
      && (img.startsWith('data:image/png') || img.startsWith('data:image/jpeg'))
      && img.length > 200;
  }

  function dibujarEncabezado(doc, data, logoUrl, y) {
    doc.setFillColor(234, 88, 12);
    doc.rect(MARGIN, y, CONTENT_W, 12, 'F');
    if (logoUrl) {
      doc.setFillColor(255, 255, 255);
      doc.rect(MARGIN + 1, y + 1, 40, 10, 'F');
      try { doc.addImage(logoUrl, 'JPEG', MARGIN + 2, y + 1.4, 36.9, 9.2, undefined, 'FAST'); } catch (e) { /* el PDF sale sin logo */ }
    } else {
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text('BACHOCO', MARGIN + 3, y + 8);
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('FECHA: ' + data.fecha + '   HORA: ' + data.hora, PAGE_W - MARGIN - 2, y + 5, { align: 'right' });
    doc.text('FOLIO: ' + data.folio, PAGE_W - MARGIN - 2, y + 10, { align: 'right' });

    y += 16;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.rect(MARGIN, y, CONTENT_W, 36, 'FD');
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const half = CONTENT_W / 2;
    const empleado = data.employeeNumber ? '   |   No. EMP: ' + data.employeeNumber : '';
    doc.text('OPERADOR: ' + data.driverName + empleado, PAGE_W / 2, y + 5.5, { align: 'center' });
    doc.setFontSize(7.5);
    const licenciaTxt = data.licencia || data.license || 'S/R';
    const vigenciaTxt = data.vigenciaLicencia || data.licenseExp || 'S/R';
    doc.text('LICENCIA: ' + licenciaTxt + '   |   VIGENCIA: ' + vigenciaTxt, PAGE_W / 2, y + 10, { align: 'center' });
    doc.line(MARGIN + 3, y + 12.5, MARGIN + CONTENT_W - 3, y + 12.5);
    doc.setFontSize(8);
    doc.text('UNIDAD: ' + data.unitId, MARGIN + 3, y + 18);
    doc.text('KM: ' + data.km, MARGIN + half + 3, y + 18);
    doc.text('TOLVA 1: ' + data.tolva1, MARGIN + 3, y + 23.5);
    doc.text('TOLVA 2: ' + data.tolva2, MARGIN + half + 3, y + 23.5);
    doc.text('DOLLY: ' + data.dolly, MARGIN + 3, y + 29);
    doc.text('ORIGEN: ' + data.origen + '   DESTINO: ' + data.destino, MARGIN + half + 3, y + 29);
    return y + 40;
  }

  function tieneContenidoNoVacio(valor) {
    if (Array.isArray(valor)) return valor.length > 0;
    if (valor && typeof valor === 'object') return Object.keys(valor).length > 0;
    return Boolean(valor);
  }

  function tieneSeccionesFull(checklistData) {
    if (!checklistData || typeof checklistData !== 'object') return false;
    if (Array.isArray(checklistData)) {
      return checklistData.some((sec) => {
        if (!sec || typeof sec !== 'object') return false;
        const id = String(sec.id || '').trim().toLowerCase();
        if (id !== 'dolly' && id !== 'tolva2') return false;
        if ('categorias' in sec) return tieneContenidoNoVacio(sec.categorias);
        return Object.keys(sec).some((k) => k !== 'id' && tieneContenidoNoVacio(sec[k]));
      });
    }
    return ['dolly', 'tolva2'].some((clave) => tieneContenidoNoVacio(checklistData[clave]));
  }

  function esModalidadSencillo(data) {
    const mod = String(data?.modalidad || '').trim().toLowerCase();
    if (mod === 'sencillo') return true;
    if (mod === 'full') return false;
    const sinTolva2 = !String(data?.tolva2 || '').trim() || String(data.tolva2).trim().toUpperCase() === 'S/N';
    const sinDolly = !String(data?.dolly || '').trim() || String(data.dolly).trim().toUpperCase() === 'S/N';
    return sinTolva2 && sinDolly && !tieneSeccionesFull(data?.checklistData);
  }

  function dibujarFirmas(doc, data, sigY) {
    const sigW = (CONTENT_W - 8) / 3;
    const esSencillo = esModalidadSencillo(data);
    let cajas;
    if (esSencillo) {
      const gap = (CONTENT_W - sigW * 2) / 3;
      cajas = [
        { img: data.firmaOp, nombre: data.driverName, cargo: 'FIRMA OPERADOR', x: MARGIN + gap },
        { img: data.firmaSup, nombre: data.supervisor || 'N/A', cargo: 'FIRMA SUPERVISOR', x: MARGIN + gap * 2 + sigW }
      ];
    } else {
      cajas = [
        { img: data.firmaOp, nombre: data.driverName, cargo: 'FIRMA OPERADOR', x: MARGIN },
        { img: data.firmaOp2, nombre: data.operador2 || 'N/A', cargo: 'FIRMA OPERADOR 2', x: MARGIN + sigW + 4 },
        { img: data.firmaSup, nombre: data.supervisor || 'N/A', cargo: 'FIRMA SUPERVISOR', x: MARGIN + (sigW + 4) * 2 }
      ];
    }
    cajas.forEach((sig) => {
      if (firmaValida(sig.img)) {
        try {
          const formato = sig.img.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
          doc.addImage(sig.img, formato, sig.x, sigY, sigW, 18, undefined, 'FAST');
        } catch (e) {
          console.warn('Error al estampar firma ' + sig.cargo + ':', e);
        }
      }
      doc.setDrawColor(100, 100, 100);
      doc.setLineWidth(0.5);
      doc.line(sig.x, sigY + 20, sig.x + sigW, sigY + 20);
      doc.setTextColor(0, 0, 0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(String(sig.nombre), sig.x + sigW / 2, sigY + 25, { align: 'center' });
      doc.setTextColor(100, 100, 100);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.text(sig.cargo, sig.x + sigW / 2, sigY + 29, { align: 'center' });
    });
  }

  global.generarPdfChecklist = function generarPdfChecklist(entrada, { logoUrl = null } = {}) {
    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const data = {
      ...entrada,
      folio: entrada.folio || 'S/F',
      unitId: entrada.unitId || '-',
      driverName: entrada.driverName || entrada.nombre || '-',
      licencia: entrada.licencia || entrada.license || '',
      vigenciaLicencia: entrada.vigenciaLicencia || entrada.licenseExp || '',
      tolva1: entrada.tolva1 || 'S/N',
      tolva2: entrada.tolva2 || 'S/N',
      dolly: entrada.dolly || 'S/N',
      km: entrada.km || '-',
      origen: entrada.origen || '-',
      destino: entrada.destino || '-',
      fecha: entrada.fecha || new Date().toLocaleDateString('es-MX'),
      hora: entrada.hora || new Date().toLocaleTimeString('es-MX')
    };
    const secciones = Array.isArray(data.checklistData) ? data.checklistData : [];

    secciones.forEach((sec, pageIndex) => {
      if (pageIndex > 0) doc.addPage();
      let y = dibujarEncabezado(doc, data, logoUrl, 13);

      doc.setFillColor(51, 65, 85);
      doc.rect(MARGIN, y, CONTENT_W, 8, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(sec.titulo || '', MARGIN + 3, y + 5.5);
      y += 12;

      const colStartY = y;
      const colBottom = colStartY + COL_HEIGHT;
      const obsY = colBottom + 3;
      const sigY = obsY + MAX_OBS_H + 2;
      const colX = [MARGIN, MARGIN + COL_W + COL_GAP, MARGIN + (COL_W + COL_GAP) * 2];
      let col = 0;

      (sec.categorias || []).forEach((cat) => {
        if (col < NUM_COLS - 1 && y + CAT_INCREMENT + ITEM_INCREMENT > colBottom) {
          col += 1;
          y = colStartY;
        }
        const cx = colX[col];
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(234, 88, 12);
        doc.setLineWidth(0.4);
        doc.rect(cx, y, COL_W, CAT_BOX_H, 'FD');
        doc.setFillColor(234, 88, 12);
        doc.rect(cx, y, 1.5, CAT_BOX_H, 'F');
        doc.setTextColor(51, 65, 85);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.text(cat.cat || '', cx + 5, y + 4.1);
        y += CAT_INCREMENT;

        (cat.items || []).forEach((entry) => {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          const itemLines = doc.splitTextToSize(entry.item || '', COL_W - 17);
          const itemHeight = Math.max(ITEM_INCREMENT, 2.5 + itemLines.length * ITEM_LINE_HEIGHT);
          if (col < NUM_COLS - 1 && y + itemHeight > colBottom) {
            col += 1;
            y = colStartY;
          }
          const cxItem = colX[col];
          const cxRight = cxItem + COL_W;

          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(238, 238, 238);
          doc.setLineWidth(0.15);
          doc.rect(cxItem, y - 3, COL_W, itemHeight - 0.5, 'FD');
          doc.setTextColor(50, 50, 50);
          doc.text(itemLines, cxItem + 3, y + 0.2);

          if (entry.estado === 'OK') {
            doc.setTextColor(22, 163, 74);
            doc.setFont('helvetica', 'bold');
            doc.text('OK', cxRight - 2, y + 0.5, { align: 'right' });
          } else if (entry.estado === 'MAL') {
            doc.setFillColor(220, 38, 38);
            doc.roundedRect(cxRight - 11, y - 2.5, 9, 5, 1, 1, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.text('MAL', cxRight - 6.5, y + 0.5, { align: 'center' });
          } else {
            doc.setTextColor(180, 180, 180);
            doc.setFont('helvetica', 'normal');
            doc.text('-', cxRight - 2, y + 0.5, { align: 'right' });
          }
          y += itemHeight;
        });
        y += 2;
      });

      dibujarBloqueNotas(doc, sec, data, obsY);

      dibujarFirmas(doc, data, sigY);
    });

    return doc;
  };
})(globalThis);
