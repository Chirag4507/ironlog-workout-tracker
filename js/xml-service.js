/**
 * IronLog XML Service
 * Real DOMParser, XPath evaluation, XMLSerializer, structure validation,
 * XSLT transformation preview, syntax highlighting, and CSV/XML export helpers.
 */
window.XMLService = (function () {
  function escapeXml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /**
   * Parse an XML string using native DOMParser and return { doc, error }.
   */
  function parseXml(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const errNode = doc.querySelector('parsererror');
    if (errNode) {
      return { doc: null, error: errNode.textContent.trim() };
    }
    return { doc, error: null };
  }

  /**
   * Query exercises XML using XPath (document.evaluate)
   */
  function queryExercisesWithXPath(xmlDoc, category) {
    const expr = category && category !== 'All'
      ? `/exerciseLibrary/exercise[@category="${category}"]`
      : '/exerciseLibrary/exercise';
    const result = xmlDoc.evaluate(expr, xmlDoc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    const items = [];
    for (let i = 0; i < result.snapshotLength; i++) {
      const node = result.snapshotItem(i);
      const getText = (tag) => (node.querySelector(tag)?.textContent || '').trim();
      items.push({
        id: node.getAttribute('id'),
        category: node.getAttribute('category'),
        name: getText('name'),
        equipment: getText('equipment'),
        difficulty: getText('difficulty'),
        primary_muscles: getText('primaryMuscles'),
        secondary_muscles: getText('secondaryMuscles'),
        default_sets: Number(getText('defaultSets') || 3),
        default_reps: getText('defaultReps') || '8-12',
        instructions: getText('instructions'),
      });
    }
    return items;
  }

  /**
   * Serialize workouts array to well-formed XML matching data/workouts_export.dtd
   */
  function buildWorkoutsXml(workouts, unit = 'kg') {
    const totalVol = workouts.reduce((sum, w) => sum + Number(w.total_volume || 0), 0);
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<?xml-stylesheet type="text/xsl" href="../data/workout_report.xsl"?>',
      `<workoutLog version="1.0" exportedAt="${new Date().toISOString()}">`,
      '  <metadata>',
      '    <app>IronLog</app>',
      `    <unit>${escapeXml(unit)}</unit>`,
      `    <totalWorkouts>${workouts.length}</totalWorkouts>`,
      `    <totalVolume>${Math.round(totalVol * 100) / 100}</totalVolume>`,
      '  </metadata>',
      '  <workouts>',
    ];

    for (const w of workouts) {
      const tplAttr = w.template_id ? ` templateId="${escapeXml(w.template_id)}"` : '';
      lines.push(`    <workout id="${escapeXml(w.id)}"${tplAttr}>`);
      lines.push(`      <title>${escapeXml(w.title)}</title>`);
      lines.push(`      <date>${escapeXml(w.workout_date)}</date>`);
      lines.push(`      <durationMinutes>${Number(w.duration_minutes || 45)}</durationMinutes>`);
      lines.push(`      <totalVolume>${Math.round(Number(w.total_volume || 0) * 100) / 100}</totalVolume>`);
      if (w.notes) {
        lines.push(`      <notes>${escapeXml(w.notes)}</notes>`);
      }
      lines.push('      <exercises>');
      for (const ex of w.exercises || []) {
        lines.push(
          `        <exercise id="${escapeXml(ex.exercise_id)}" name="${escapeXml(ex.exercise_name)}" category="${escapeXml(ex.category || '')}">`
        );
        for (const s of ex.sets || []) {
          const rpeAttr = s.rpe !== null && s.rpe !== undefined && s.rpe !== '' ? ` rpe="${escapeXml(s.rpe)}"` : '';
          lines.push(
            `          <set number="${Number(s.set_number)}" type="${escapeXml(s.set_type || 'normal')}" weight="${Number(s.weight)}" reps="${Number(s.reps)}"${rpeAttr} completed="${s.completed ? 1 : 0}" />`
          );
        }
        lines.push('        </exercise>');
      }
      lines.push('      </exercises>');
      lines.push('    </workout>');
    }
    lines.push('  </workouts>');
    lines.push('</workoutLog>');
    return lines.join('\n');
  }

  /**
   * Validate and extract workout objects from an imported XML string.
   */
  function validateAndParseWorkoutImport(xmlText) {
    const { doc, error } = parseXml(xmlText);
    if (error) {
      return { valid: false, errors: [`XML Parse Error: ${error}`], workouts: [] };
    }

    const errors = [];
    const rootName = doc.documentElement.nodeName;
    if (rootName !== 'workoutLog' && rootName !== 'workout') {
      errors.push(`Unexpected root element <${rootName}>. Expected <workoutLog> or <workout>.`);
      return { valid: false, errors, workouts: [] };
    }

    const workoutNodes = rootName === 'workout'
      ? [doc.documentElement]
      : Array.from(doc.querySelectorAll('workouts > workout, workoutLog > workout'));

    if (workoutNodes.length === 0) {
      errors.push('No <workout> elements found in XML document.');
      return { valid: false, errors, workouts: [] };
    }

    const parsed = [];
    workoutNodes.forEach((node, idx) => {
      const title = (node.querySelector(':scope > title')?.textContent || '').trim();
      const date = (node.querySelector(':scope > date')?.textContent || '').trim();
      const dur = Number(node.querySelector(':scope > durationMinutes')?.textContent || 45);
      const notes = (node.querySelector(':scope > notes')?.textContent || '').trim();
      if (!title) errors.push(`Workout #${idx + 1}: missing <title>.`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        errors.push(`Workout #${idx + 1}: <date> "${date}" should be YYYY-MM-DD.`);
      }
      const exNodes = Array.from(node.querySelectorAll(':scope > exercises > exercise'));
      const exercises = exNodes.map((exNode) => {
        const sets = Array.from(exNode.querySelectorAll('set')).map((s, sIdx) => ({
          set_number: Number(s.getAttribute('number') || sIdx + 1),
          set_type: s.getAttribute('type') || 'normal',
          weight: Number(s.getAttribute('weight') || 0),
          reps: Number(s.getAttribute('reps') || 0),
          rpe: s.getAttribute('rpe') ? Number(s.getAttribute('rpe')) : null,
          completed: s.getAttribute('completed') !== '0' && s.getAttribute('completed') !== 'false',
        }));
        return {
          exercise_id: exNode.getAttribute('id') || 'custom-ex',
          exercise_name: exNode.getAttribute('name') || exNode.getAttribute('id') || 'Exercise',
          category: exNode.getAttribute('category') || 'Chest',
          sets,
        };
      });
      parsed.push({
        title: title || 'Imported Workout',
        workout_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
        duration_minutes: dur || 45,
        notes,
        template_id: node.getAttribute('templateId') || null,
        exercises,
      });
    });

    return { valid: errors.length === 0, errors, workouts: parsed };
  }

  /**
   * Transform workout XML with data/workout_report.xsl using browser XSLTProcessor
   */
  async function transformWithXslt(xmlText) {
    const xslResp = await fetch('data/workout_report.xsl');
    if (!xslResp.ok) throw new Error('Could not load XSLT stylesheet');
    const xslText = await xslResp.text();
    const { doc: xmlDoc, error: xe } = parseXml(xmlText);
    const { doc: xslDoc, error: se } = parseXml(xslText);
    if (xe || se) throw new Error(xe || se);

    const processor = new XSLTProcessor();
    processor.importStylesheet(xslDoc);
    const resultDoc = processor.transformToDocument(xmlDoc);
    return new XMLSerializer().serializeToString(resultDoc);
  }

  /**
   * Syntax highlight XML safely for in-app code viewer
   */
  function highlightXml(xmlStr) {
    return escapeHtml(xmlStr)
      .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="xml-cmt">$1</span>')
      .replace(/(&lt;\/?)([\w:-]+)([\s\S]*?)(\/?&gt;)/g, (_, open, tag, attrs, close) => {
        const hiAttrs = attrs.replace(/([\w:-]+)=(&quot;.*?&quot;)/g, '<span class="xml-attr">$1</span>=<span class="xml-val">$2</span>');
        return `<span class="xml-tag">${open}${tag}</span>${hiAttrs}<span class="xml-tag">${close}</span>`;
      });
  }

  function downloadFile(content, filename, mimeType = 'application/xml') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function buildCsv(workouts, unit = 'kg') {
    const rows = [['Workout ID', 'Date', 'Title', 'Duration (min)', 'Exercise', 'Category', 'Set #', 'Type', `Weight (${unit})`, 'Reps', 'RPE', 'Completed', 'Est 1RM']];
    for (const w of workouts) {
      for (const ex of w.exercises || []) {
        for (const s of ex.sets || []) {
          rows.push([
            w.id,
            w.workout_date,
            `"${String(w.title || '').replace(/"/g, '""')}"`,
            w.duration_minutes,
            `"${String(ex.exercise_name || '').replace(/"/g, '""')}"`,
            ex.category || '',
            s.set_number,
            s.set_type || 'normal',
            s.weight,
            s.reps,
            s.rpe ?? '',
            s.completed ? '1' : '0',
            s.estimated_1rm ?? '',
          ]);
        }
      }
    }
    return rows.map((r) => r.join(',')).join('\n');
  }

  return {
    parseXml,
    queryExercisesWithXPath,
    buildWorkoutsXml,
    validateAndParseWorkoutImport,
    transformWithXslt,
    highlightXml,
    downloadFile,
    buildCsv,
  };
})();
