document.addEventListener('DOMContentLoaded', function () {
    const margin = { top: 60, right: 40, bottom: 40, left: 40 };
    const width = 1500 - margin.left - margin.right;
    const height = 700 - margin.top - margin.bottom;

    const svg = d3.select("#graph-container").append("svg")
        .attr("width", width + margin.left + margin.right)
        .attr("height", height + margin.top + margin.bottom)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    const linkGroup = svg.append("g").attr("class", "links");
    const nodeGroup = svg.append("g").attr("class", "nodes");
    const axisGroup = svg.append("g").attr("class", "timeline-axis");
    const backButton = d3.select("#back-button");
    const startDateInput = d3.select("#start-date-filter");
    const endDateInput = d3.select("#end-date-filter");
    const tooltip = d3.select("#tooltip");
    
    let lastFocusedNodeId = null;
    let currentStartDateFilter, currentEndDateFilter;

    d3.json("data.json").then(function (fullGraph) {
        const parseDate = d3.timeParse("%Y-%m-%d");
        const formatDateForInput = d3.timeFormat("%Y-%m-%d");

        fullGraph.nodes.forEach(n => {
            if(n.startDate) n.startDate = parseDate(n.startDate);
            if(n.endDate) n.endDate = parseDate(n.endDate);
            if(n.plannedEndDate) n.plannedEndDate = parseDate(n.plannedEndDate);
            if (n.plannedAbsences) {
                n.plannedAbsences.forEach(abs => {
                    abs.startDate = parseDate(abs.startDate);
                    abs.endDate = parseDate(abs.endDate);
                });
            }
        });
        
        const [minDate, maxDate] = d3.extent(fullGraph.nodes.flatMap(n => [n.startDate, n.endDate]).filter(d => d));
        currentStartDateFilter = minDate;
        currentEndDateFilter = maxDate;

        startDateInput.attr("value", formatDateForInput(minDate));
        endDateInput.attr("value", formatDateForInput(maxDate));
        
        startDateInput.on("change", handleDateChange);
        endDateInput.on("change", handleDateChange);

        function handleDateChange() {
            currentStartDateFilter = parseDate(startDateInput.property("value"));
            currentEndDateFilter = parseDate(endDateInput.property("value"));
            drawJourneyView(fullGraph);
        }

        // --- THIS IS THE FIX ---
        // The button is now correctly and simply mapped to the corrected function.
        backButton.on("click", () => drawJourneyView(fullGraph));
        
        drawJourneyView(fullGraph); // Initial draw

        function drawJourneyView(graph) {
            lastFocusedNodeId = null;
            backButton.style("display", "none");
            d3.select("#date-filters").style("display", "flex");
            
            // Brute-force clear the SVG to guarantee a clean slate. This is the core fix.
            nodeGroup.selectAll("*").remove();
            linkGroup.selectAll("*").remove();

            const timeScale = d3.scaleTime().domain([currentStartDateFilter, currentEndDateFilter]).range([0, width]);

            const journeyNodes = graph.nodes.filter(n => n.type !== 'CaseManager');
            const streamPadding = 120;
            journeyNodes.forEach(node => {
                if (node.id === 'Client Intake') { node.width = 150; } 
                else { node.width = Math.max(10, timeScale(node.endDate) - timeScale(node.startDate)); }
                node.x = timeScale(node.startDate);
                node.y = node.layout.stream * streamPadding;
            });
            
            axisGroup.style("opacity", 1);
            const axis = d3.axisTop(timeScale).ticks(d3.timeMonth.every(1)).tickFormat(d3.timeFormat("%b '%y"));
            axisGroup.call(axis);
            axisGroup.selectAll("text").style("text-anchor", "start").attr("dx", "0.5em").attr("dy", "-0.5em").attr("transform", "rotate(-45)");

            linkGroup.selectAll("path.link").data(graph.links, d => `${d.source}-${d.target}`)
                .join("path").attr("class", "link journey-link").style("opacity", 1)
                .attr("d", link => {
                    const sourceNode = journeyNodes.find(n => n.id === link.source);
                    const targetNode = journeyNodes.find(n => n.id === link.target);
                    if (!sourceNode || !targetNode) return "M0,0";
                    let sx, sy, tx, ty, path;
                    const nodeHeight = 40;
                    if (sourceNode.layout.stream !== targetNode.layout.stream) {
                        sx = targetNode.x; sy = sourceNode.y + nodeHeight;
                        tx = targetNode.x; ty = targetNode.y;
                        path = `M${sx},${sy} V${ty}`;
                    } else {
                        sx = sourceNode.x + sourceNode.width; sy = sourceNode.y + nodeHeight / 2;
                        tx = targetNode.x; ty = targetNode.y + nodeHeight / 2;
                        path = `M${sx},${sy} C${sx + 50},${sy} ${tx - 50},${ty} ${tx},${ty}`;
                    }
                    return path;
                });
            
            const nodes = nodeGroup.selectAll("g.node").data(journeyNodes, d => d.id).join("g")
                .attr("class", d => `node node-type-${d.type} node-sub-type-${d.case_sub_type || ''} ${d.type === 'Case' ? 'clickable' : ''}`)
                .attr("transform", d => `translate(${d.x}, ${d.y})`).style("opacity", 1)
                .on("click", (event, d) => { if (d.type === 'Case') drawFocusView(d, graph); })
                .on("mouseover", function(event, d) {
                    if (d.type !== 'Case') return;
                    const manager = graph.nodes.find(n => n.id === d.caseManagerId);
                    const managerName = manager ? manager.id : 'N/A';
                    let durationText = 'Ongoing';
                    if (d.endDate) {
                        const durationDays = Math.ceil((d.endDate - d.startDate) / (1000 * 60 * 60 * 24));
                        durationText = `${durationDays} day${durationDays !== 1 ? 's' : ''}`;
                    }
                    const plannedEndDateText = d.plannedEndDate ? d.plannedEndDate.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : 'N/A';
                    let tooltipHtml = `<strong>Case:</strong> ${d.id}<br><strong>Duration:</strong> ${durationText}<br><strong>Planned End:</strong> ${plannedEndDateText}<br><strong>Case Manager:</strong> ${managerName}`;
                    if (d.id === 'Transitional Housing Case' && d.room) { tooltipHtml += `<br><strong>Room:</strong> ${d.room}`; }
                    tooltip.style("opacity", 1).style("left", (event.pageX + 15) + "px").style("top", (event.pageY + 15) + "px").html(tooltipHtml);
                })
                .on("mouseout", function() { tooltip.style("opacity", 0); });

            nodes.append("rect").attr("class", "node-rect").attr("width", d => d.width).attr("height", 40);
            nodes.filter(d => d.plannedAbsences).selectAll("rect.absence-segment").data(d => d.plannedAbsences).enter().append("rect").attr("class", "absence-segment")
                 .attr("x", a => timeScale(a.startDate) - timeScale(nodes.datum().startDate))
                 .attr("width", a => timeScale(a.endDate) - timeScale(a.startDate))
                 .attr("height", 40);
            nodes.append("foreignObject").attr("width", d => d.width).attr("height", 40)
                 .html(d => `<div xmlns="http://www.w3.org/1999/xhtml" class="node-label">${d.id}</div>`);
        }

        function drawFocusView(focusedNode, graph) {
            backButton.style("display", "block");
            d3.select("#date-filters").style("display", "none");
            axisGroup.style("opacity", 0);
            linkGroup.selectAll("path.link").remove();
            
            const focusCenter = { x: width / 2, y: margin.top + 50 };
            
            let focusDirection = 'center';
            if (lastFocusedNodeId) {
                const lastNextCases = graph.links.filter(l => l.source === lastFocusedNodeId).map(l => l.target);
                const lastPrevCases = graph.links.filter(l => l.target === lastFocusedNodeId).map(l => l.source);
                if (lastNextCases.includes(focusedNode.id)) focusDirection = 'left';
                if (lastPrevCases.includes(focusedNode.id)) focusDirection = 'right';
            }
            
            let visibleNodesData = [];
            let focusLinksData = [];

            if (focusedNode.type === 'Case') {
                const previousCases = graph.links.filter(l => l.target === focusedNode.id).map(l => graph.nodes.find(n => n.id === l.source)).filter(Boolean);
                const nextCases = graph.links.filter(l => l.source === focusedNode.id).map(l => graph.nodes.find(n => n.id === l.target)).filter(Boolean);
                const manager = graph.nodes.find(n => n.id === focusedNode.caseManagerId);
                const absences = (focusedNode.plannedAbsences || []).map((abs, i) => ({
                    id: `absence-${focusedNode.id}-${i}`, type: 'Absence',
                    startDate: abs.startDate, endDate: abs.endDate,
                    details: `Reason: ${abs.reason}`
                }));
                
                visibleNodesData = [focusedNode, ...previousCases, ...nextCases];
                if (manager) visibleNodesData.push(manager);
                visibleNodesData.push(...absences);
                visibleNodesData.forEach(node => { if (node.id !== focusedNode.id) focusLinksData.push({ source: focusedNode, target: node }); });

            } else if (focusedNode.type === 'CaseManager') {
                const managedCases = graph.nodes.filter(n => n.caseManagerId === focusedNode.id);
                visibleNodesData = [focusedNode, ...managedCases];
                managedCases.forEach(c => focusLinksData.push({ source: focusedNode, target: c }));
            }

            const selection = nodeGroup.selectAll("g.node").data(visibleNodesData, d => d.id);

            selection.exit().each(function(d) {
                const node = d3.select(this);
                let exitTransform = `translate(${focusCenter.x}, ${focusCenter.y})`;
                if (lastFocusedNodeId) {
                    const lastNextCases = graph.links.filter(l => l.source === lastFocusedNodeId).map(l => l.target);
                    const lastPrevCases = graph.links.filter(l => l.target === lastFocusedNodeId).map(l => l.source);
                    if (lastNextCases.includes(d.id)) exitTransform = `translate(${width + 300}, ${this.transform.baseVal[0].matrix.f})`;
                    if (lastPrevCases.includes(d.id)) exitTransform = `translate(-300, ${this.transform.baseVal[0].matrix.f})`;
                }
                node.style("opacity", 0).attr("transform", exitTransform);
            }).transition().delay(600).remove();

            const enterSelection = selection.enter().append("g")
                .attr("class", d => `node node-type-${d.type || ''} node-sub-type-${d.case_sub_type || ''} ${d.type === 'Case' || d.type === 'CaseManager' ? 'clickable' : ''}`)
                .style("opacity", 0)
                .attr("transform", d => {
                    const caseRowY = focusCenter.y;
                    if (d.type === 'Case' && focusedNode.type === 'Case') {
                        const nextCases = graph.links.filter(l => l.source === focusedNode.id).map(l => l.target);
                        const prevCases = graph.links.filter(l => l.target === focusedNode.id).map(l => l.source);
                        if (nextCases.includes(d.id)) return `translate(${width + 300}, ${caseRowY})`;
                        if (prevCases.includes(d.id)) return `translate(-300, ${caseRowY})`;
                    }
                    if (focusDirection === 'left') return `translate(${width + 300}, ${caseRowY})`;
                    if (focusDirection === 'right') return `translate(-300, ${caseRowY})`;
                    return `translate(${focusCenter.x}, ${focusCenter.y})`;
                });
            
            const mergedSelection = enterSelection.merge(selection)
                .on("click", (event, d) => {
                    if (d.id !== focusedNode.id && (d.type === 'Case' || d.type === 'CaseManager')) {
                        drawFocusView(d, graph);
                    }
                });

            mergedSelection.each(function(d) {
                const s = d3.select(this);
                s.selectAll("*").remove();
                let w, h, label, detailsHtml;
                if(d.id === focusedNode.id) { [w, h] = [300, 100]; } else { [w, h] = [220, 80]; }
                label = d.id.startsWith('absence-') ? 'Planned Absence' : d.id;
                if ((d.type === 'Case' || d.type === 'Absence') && d.startDate) {
                    const options = { year: 'numeric', month: 'short', day: 'numeric' };
                    const formattedStartDate = d.startDate.toLocaleDateString('en-US', options);
                    let formattedEndDate = 'Ongoing', durationText = 'Ongoing';
                    if (d.endDate) {
                        formattedEndDate = d.endDate.toLocaleDateString('en-US', options);
                        const durationDays = Math.ceil((d.endDate - d.startDate) / (1000 * 60 * 60 * 24));
                        durationText = `${durationDays} day${durationDays !== 1 ? 's' : ''}`;
                    }
                    detailsHtml = `<div class="node-details"><strong>Start:</strong> ${formattedStartDate}<br/><strong>End:</strong> ${formattedEndDate}<br/><strong>Duration:</strong> ${durationText}</div>`;
                } else {
                    detailsHtml = `<div class="node-details">${d.details || ''}</div>`;
                }
                s.append("rect").attr("class", "node-rect").attr("width", w).attr("height", h);
                s.append("foreignObject").attr("width", w).attr("height", h)
                    .html(`<div xmlns="http://www.w3.org/1999/xhtml" class="node-label">${label}${detailsHtml}</div>`);
            });
            
            const linkSelection = linkGroup.selectAll("line.focus-link").data(focusLinksData, d => `${d.source.id}-${d.target.id}`);
            linkSelection.exit().style("opacity", 0).transition().delay(600).remove();
            const enterLinks = linkSelection.enter().append("line").attr("class", "link focus-link")
                .style("opacity", 0)
                .attr("x1", focusCenter.x).attr("y1", focusCenter.y)
                .attr("x2", focusCenter.x).attr("y2", focusCenter.y);

            setTimeout(() => {
                const nodePositions = new Map();
                mergedSelection.style("opacity", 1)
                    .attr("transform", d => {
                        let x, y, w, h;
                        if (d.id === focusedNode.id) {
                            [w, h] = [300, 100]; x = focusCenter.x - w/2; y = focusCenter.y;
                        } else if (focusedNode.type === 'Case') {
                            const caseRowY = focusCenter.y;
                            const managerRowY = caseRowY + 160;
                            const absenceRowY = managerRowY + 100;
                            const focusNodeWidth = 300;
                            const sideNodeWidth = 220;
                            const horizontalGap = 40;
                            [w, h] = [220, 80];
                            const prevCases = graph.links.filter(l => l.target === focusedNode.id).map(l => graph.nodes.find(n => n.id === l.source)).filter(Boolean);
                            const nextCases = graph.links.filter(l => l.source === focusedNode.id).map(l => graph.nodes.find(n => n.id === l.target)).filter(Boolean);
                            const prevIndex = prevCases.findIndex(c => c.id === d.id);
                            if(prevIndex !== -1) { x = focusCenter.x - focusNodeWidth/2 - horizontalGap - w; y = caseRowY + prevIndex * 90; }
                            else {
                                const nextIndex = nextCases.findIndex(c => c.id === d.id);
                                if(nextIndex !== -1) { x = focusCenter.x + focusNodeWidth/2 + horizontalGap; y = caseRowY + nextIndex * 90; }
                                else if(d.type === 'CaseManager') { x = focusCenter.x - w/2; y = managerRowY; }
                                else if(d.type === 'Absence') {
                                    const absences = (focusedNode.plannedAbsences || []);
                                    const absIndex = absences.findIndex(a => `absence-${focusedNode.id}-${absences.indexOf(a)}` === d.id);
                                    const totalWidth = absences.length * (w + 20) - 20;
                                    const startX = focusCenter.x - (totalWidth/2);
                                    x = startX + absIndex * (w + 20); y = absenceRowY;
                                }
                            }
                        } else if (focusedNode.type === 'CaseManager') {
                            const managedCases = graph.nodes.filter(n => n.caseManagerId === focusedNode.id);
                            const caseIndex = managedCases.findIndex(c => c.id === d.id);
                            const caseRowY = focusCenter.y + 160;
                            [w, h] = [220, 80];
                            const totalWidth = managedCases.length * (w + 20) - 20;
                            const startX = focusCenter.x - (totalWidth/2);
                            x = startX + caseIndex * (w + 20); y = caseRowY;
                        }
                        nodePositions.set(d.id, {x: x + w/2, y: y + h/2});
                        return `translate(${x}, ${y})`;
                    });
                
                enterLinks.merge(linkSelection)
                    .style("opacity", 1)
                    .attr("x1", d => nodePositions.get(d.source.id).x)
                    .attr("y1", d => nodePositions.get(d.source.id).y)
                    .attr("x2", d => nodePositions.get(d.target.id).x)
                    .attr("y2", d => nodePositions.get(d.target.id).y);
            }, 10);

            lastFocusedNodeId = focusedNode.id;
        }
    });
});