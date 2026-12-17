import { useState, type MouseEvent } from 'react';
import type { FlowNodeContract as FlowNode } from '@notifyiq/schemas';
import { Icon } from '../ui/Icon';
import {
  getNodeColor,
  makeHandleId,
  type InteractiveButtonItem,
  type InteractiveListSection,
} from './FlowCanvasTypes';

interface FlowNodeCardProps {
  node: FlowNode;
  isSelected: boolean;
  isHighlighted: boolean;
  isLocked: boolean;
  isConnectingFrom: boolean;
  connectingSourceNodeId: string | null;
  onStartDragNode: (e: MouseEvent, nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onInspectNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onUpdateNodeData: (nodeId: string, patch: Record<string, any>) => void;
  onStartConnectHandle: (e: MouseEvent, nodeId: string, sourceHandle: string, label?: string) => void;
  onCompleteConnectTarget: (e: MouseEvent, targetNodeId: string) => void;
  onOpenTemplatePicker: (nodeId: string) => void;
  onSpawnChildNode?: (sourceNodeId: string, sourceHandle: string, nodeType: FlowNode['type'], label?: string) => void;
}

const STONE_BODY_BG = '#EAE6DF';
const CARD_WHITE = '#FFFFFF';
const TEAL_PRIMARY = '#0F766E';
const TEAL_ACCENT = '#0D9488';

export function FlowNodeCard({
  node,
  isSelected,
  isHighlighted,
  isLocked,
  connectingSourceNodeId,
  onStartDragNode,
  onSelectNode,
  onInspectNode,
  onDeleteNode,
  onUpdateNodeData,
  onStartConnectHandle,
  onCompleteConnectTarget,
  onOpenTemplatePicker,
  onSpawnChildNode,
}: FlowNodeCardProps) {
  const [kwInput, setKwInput] = useState('');
  const [aiKwInput, setAiKwInput] = useState('');
  const [showAddContentMenu, setShowAddContentMenu] = useState(false);

  const data: Record<string, any> = node.data || {};
  const canDropTarget = Boolean(connectingSourceNodeId && connectingSourceNodeId !== node.id);

  const renderPortDot = (
    handleId: string,
    title: string,
    edgeLabel?: string,
    extraStyle?: React.CSSProperties,
  ) => (
    <button
      type="button"
      data-handle-node={node.id}
      data-handle-id={handleId}
      data-handle-kind="source"
      title={title}
      onMouseDown={(e) => {
        e.stopPropagation();
        onStartConnectHandle(e, node.id, handleId, edgeLabel);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onStartConnectHandle(e, node.id, handleId, edgeLabel);
      }}
      style={{
        width: '12px',
        height: '12px',
        borderRadius: '50%',
        border: '2px solid #FFFFFF',
        backgroundColor: '#1E293B',
        boxShadow: '0 0 0 1.5px #0F766E',
        cursor: 'crosshair',
        padding: 0,
        flexShrink: 0,
        transition: 'transform 0.12s ease, background-color 0.12s ease',
        ...extraStyle,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = TEAL_ACCENT;
        e.currentTarget.style.transform = 'scale(1.25)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = '#1E293B';
        e.currentTarget.style.transform = 'scale(1)';
      }}
    />
  );

  const renderTargetPort = () => (
    <div
      data-handle-node={node.id}
      data-handle-id="target"
      data-handle-kind="target"
      title="Drop connection here"
      onMouseUp={(e) => {
        if (canDropTarget) {
          e.stopPropagation();
          onCompleteConnectTarget(e, node.id);
        }
      }}
      onClick={(e) => {
        if (canDropTarget) {
          e.stopPropagation();
          onCompleteConnectTarget(e, node.id);
        }
      }}
      style={{
        position: 'absolute',
        left: '-7px',
        top: '20px',
        width: '12px',
        height: '12px',
        borderRadius: '50%',
        border: '2px solid #FFFFFF',
        backgroundColor: canDropTarget ? '#10B981' : '#0F766E',
        boxShadow: canDropTarget ? '0 0 0 3px rgba(16, 185, 129, 0.35)' : '0 0 0 1px #CBD5E1',
        cursor: canDropTarget ? 'pointer' : 'default',
        zIndex: 5,
      }}
    />
  );

  /* ── 1. FLOW START NODE (Matches Screenshot 2 Left) ────────────────────────── */
  if (node.type === 'trigger') {
    const keywords: string[] = Array.isArray(data.keywords) ? data.keywords : [];
    const regexStr = typeof data.regex === 'string' ? data.regex : '';
    const caseSensitive = Boolean(data.caseSensitiveRegex);
    const tplName = typeof data.triggerTemplateName === 'string' ? data.triggerTemplateName : '';
    const triggerType = data.triggerType || 'keyword';

    const addKeyword = (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      if (!keywords.includes(cleaned)) {
        onUpdateNodeData(node.id, {
          triggerType: 'keyword',
          keywords: [...keywords, cleaned],
        });
      }
      setKwInput('');
    };

    return (
      <div
        data-node-id={node.id}
        onMouseDown={(e) => {
          if (!isLocked) onStartDragNode(e, node.id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelectNode(node.id);
        }}
        style={{
          position: 'absolute',
          left: `${node.position.x}px`,
          top: `${node.position.y}px`,
          width: '296px',
          borderRadius: '14px',
          backgroundColor: TEAL_PRIMARY,
          padding: '5px',
          boxShadow: isHighlighted
            ? '0 0 0 3px #10b981, 0 10px 26px rgba(15, 118, 110, 0.25)'
            : isSelected
            ? '0 0 0 2px #0ea5e9, 0 10px 26px rgba(15, 23, 42, 0.16)'
            : '0 6px 18px rgba(15, 23, 42, 0.12)',
          zIndex: isSelected || isHighlighted ? 20 : 10,
          userSelect: 'none',
        }}
      >
        {/* Header Bar */}
        <div
          style={{
            backgroundColor: '#F3F7F6',
            borderRadius: '10px',
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '5px',
            cursor: isLocked ? 'default' : 'grab',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: TEAL_PRIMARY }}>
            <Icon name="fork" size={16} />
            <span style={{ fontSize: '14.5px', fontWeight: 700 }}>Flow Start</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onInspectNode(node.id);
              }}
              title="Open trigger properties"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748B',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
              }}
            >
              <Icon name="sliders" size={13} />
            </button>
            {renderPortDot('start', 'Drag to connect Flow Start')}
          </div>
        </div>

        {/* Stone Body */}
        <div
          style={{
            backgroundColor: STONE_BODY_BG,
            borderRadius: '10px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Keywords input */}
          <div>
            <div style={{ fontSize: '11.5px', color: '#475569', fontWeight: 600, marginBottom: '5px' }}>
              Type, press enter to add keyword
            </div>
            <div
              style={{
                backgroundColor: CARD_WHITE,
                borderRadius: '8px',
                padding: '6px 8px',
                border: '1px solid #DDD7CE',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4px',
                alignItems: 'center',
              }}
            >
              {keywords.map((kw) => (
                <span
                  key={kw}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    backgroundColor: '#CCFBF1',
                    color: '#0F766E',
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '2px 7px',
                    borderRadius: '999px',
                  }}
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNodeData(node.id, {
                        keywords: keywords.filter((k) => k !== kw),
                      })
                    }
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#0F766E',
                      cursor: 'pointer',
                      padding: 0,
                      fontWeight: 800,
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={kwInput}
                onChange={(e) => setKwInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addKeyword(kwInput);
                  }
                }}
                onBlur={() => {
                  if (kwInput.trim()) addKeyword(kwInput);
                }}
                placeholder="Enter keywords"
                style={{
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: '12.5px',
                  color: '#334155',
                  width: '100%',
                  minWidth: '90px',
                  padding: '4px 2px',
                }}
              />
            </div>
          </div>

          {/* Regex match */}
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
              <span style={{ fontSize: '11.5px', color: '#475569', lineHeight: 1.35 }}>
                Enter regex to match substring trigger. Enable toggle for case sensitive regex.
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={caseSensitive}
                onClick={() => onUpdateNodeData(node.id, { caseSensitiveRegex: !caseSensitive })}
                title="Case sensitive regex"
                style={{
                  width: '38px',
                  height: '20px',
                  borderRadius: '999px',
                  border: 'none',
                  backgroundColor: caseSensitive ? TEAL_ACCENT : '#94A3B8',
                  position: 'relative',
                  cursor: 'pointer',
                  flexShrink: 0,
                  marginTop: '2px',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '2px',
                    left: caseSensitive ? '20px' : '2px',
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    transition: 'left 0.15s ease',
                  }}
                />
              </button>
            </div>
            <input
              type="text"
              value={regexStr}
              onChange={(e) =>
                onUpdateNodeData(node.id, {
                  triggerType: triggerType === 'any_message' ? 'keyword' : triggerType,
                  regex: e.target.value,
                })
              }
              placeholder="Enter Regex"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                backgroundColor: CARD_WHITE,
                border: '1px solid #DDD7CE',
                borderRadius: '8px',
                padding: '9px 10px',
                fontSize: '12.5px',
                color: '#334155',
                textAlign: regexStr ? 'left' : 'center',
              }}
            />
          </div>

          {/* Choose Template */}
          <div>
            <div style={{ fontSize: '11.5px', color: '#475569', fontWeight: 600, marginBottom: '5px' }}>
              Add upto 1 template to begin flow
            </div>
            {tplName ? (
              <div
                style={{
                  backgroundColor: CARD_WHITE,
                  border: '1px solid #99F6E4',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: TEAL_PRIMARY,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {tplName}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateNodeData(node.id, { triggerTemplateName: '' })}
                  style={{ border: 'none', background: 'none', color: '#EF4444', cursor: 'pointer', fontWeight: 700 }}
                >
                  ×
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onOpenTemplatePicker(node.id)}
                style={{
                  width: '100%',
                  backgroundColor: CARD_WHITE,
                  border: '1px solid #DDD7CE',
                  borderRadius: '8px',
                  padding: '9px 10px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#334155',
                  cursor: 'pointer',
                }}
              >
                Choose Template
              </button>
            )}
          </div>

          {/* Compact Trigger Mode Pill */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', paddingTop: '2px', minWidth: 0 }}>
            <span style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 600, flexShrink: 0 }}>Mode:</span>
            <select
              value={triggerType}
              onChange={(e) => onUpdateNodeData(node.id, { triggerType: e.target.value })}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: '11px',
                padding: '4px 8px',
                borderRadius: '6px',
                border: '1px solid #DDD7CE',
                backgroundColor: '#FFFFFF',
                color: '#1E293B',
              }}
            >
              <option value="keyword">Keyword / Regex / AI</option>
              <option value="any_message">Any Inbound Message</option>
              <option value="api_trigger">External API Trigger</option>
              <option value="webhook">Inbound Webhook</option>
              <option value="whatsapp_flow_submitted">WA Flow Submitted</option>
            </select>
          </div>
        </div>
      </div>
    );
  }

  /* ── 2. MESSAGE NODE (Matches Screenshot 1 & Screenshot 2 Right) ────────────── */
  if (node.type === 'send_message') {
    const aiKeywords: string[] = Array.isArray(data.aiKeywords) ? data.aiKeywords : [];
    const buttons: InteractiveButtonItem[] = Array.isArray(data.buttons) ? data.buttons : [];
    const listSections: InteractiveListSection[] = Array.isArray(data.listSections) ? data.listSections : [];
    const hasList = listSections.length > 0;
    const headerText: string = data.headerText || '';
    const messageText: string = data.messageText || '';
    const footerText: string = data.footerText || '';
    const delaySeconds = data.delaySeconds ?? '';
    const timeoutEnabled = Boolean(data.timeoutEnabled);
    const timeoutSeconds = data.timeoutSeconds ?? 300;
    const showHeaderFooter = Boolean(data.showHeaderFooter || headerText || footerText);

    const addAiKeyword = (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      if (!aiKeywords.includes(cleaned)) {
        onUpdateNodeData(node.id, { aiKeywords: [...aiKeywords, cleaned] });
      }
      setAiKwInput('');
    };

    const handleAddButton = () => {
      if (buttons.length >= 3) return;
      onUpdateNodeData(node.id, {
        buttons: [
          ...buttons,
          { id: makeHandleId('btn'), title: `Button ${buttons.length + 1}` },
        ],
      });
    };

    const handleAddListRow = (sectionIdx: number) => {
      const next = listSections.map((sec, idx) =>
        idx === sectionIdx
          ? {
              ...sec,
              rows: [
                ...(sec.rows || []),
                {
                  id: makeHandleId('list'),
                  title: `Option ${(sec.rows?.length || 0) + 1}`,
                  description: 'Option description',
                },
              ],
            }
          : sec,
      );
      onUpdateNodeData(node.id, { listSections: next });
    };

    return (
      <div
        data-node-id={node.id}
        onMouseDown={(e) => {
          if (!isLocked) onStartDragNode(e, node.id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelectNode(node.id);
        }}
        style={{
          position: 'absolute',
          left: `${node.position.x}px`,
          top: `${node.position.y}px`,
          width: '300px',
          borderRadius: '14px',
          backgroundColor: CARD_WHITE,
          border: isHighlighted
            ? '2px solid #10B981'
            : isSelected
            ? '2px solid #0EA5E9'
            : canDropTarget
            ? '2px dashed #10B981'
            : '1px solid #E2E8F0',
          boxShadow: isSelected
            ? '0 10px 28px rgba(14, 165, 233, 0.2)'
            : '0 6px 20px rgba(15, 23, 42, 0.08)',
          padding: '8px',
          zIndex: isSelected || isHighlighted ? 20 : 10,
          userSelect: 'none',
        }}
      >
        {renderTargetPort()}

        {/* Card Header with Green Left Stripe */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#F4F7F8',
            borderRadius: '10px',
            padding: '8px 10px',
            marginBottom: '8px',
            borderLeft: `5px solid ${TEAL_PRIMARY}`,
            cursor: isLocked ? 'default' : 'grab',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: TEAL_PRIMARY }}>
            <Icon name="chats" size={15} />
            <span style={{ fontSize: '14px', fontWeight: 700 }}>
              {data.label && data.label !== 'Message' ? data.label : 'Message'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onInspectNode(node.id);
              }}
              title="Open message properties"
              style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '2px' }}
            >
              <Icon name="sliders" size={13} />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteNode(node.id);
              }}
              title="Delete node"
              style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '2px' }}
            >
              <Icon name="trash" size={13} />
            </button>
            {buttons.length === 0 && !hasList &&
              renderPortDot('default', 'Drag to connect next node')}
          </div>
        </div>

        {/* Warm Stone Inner Container */}
        <div
          style={{
            backgroundColor: STONE_BODY_BG,
            borderRadius: '10px',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* AI Keywords */}
          <div>
            <div style={{ fontSize: '11px', color: '#475569', fontWeight: 600, marginBottom: '4px' }}>
              Type, press enter to add AI keyword
            </div>
            <div
              style={{
                backgroundColor: CARD_WHITE,
                borderRadius: '8px',
                padding: '5px 8px',
                border: '1px solid #DDD7CE',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4px',
              }}
            >
              {aiKeywords.map((kw) => (
                <span
                  key={kw}
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 600,
                    backgroundColor: '#E0F2FE',
                    color: '#0369A1',
                    padding: '2px 6px',
                    borderRadius: '999px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNodeData(node.id, { aiKeywords: aiKeywords.filter((k) => k !== kw) })
                    }
                    style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: '#0369A1' }}
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={aiKwInput}
                onChange={(e) => setAiKwInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addAiKeyword(aiKwInput);
                  }
                }}
                onBlur={() => {
                  if (aiKwInput.trim()) addAiKeyword(aiKwInput);
                }}
                placeholder="Enter AI keywords"
                style={{
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: '12px',
                  color: '#334155',
                  width: '100%',
                  padding: '3px 2px',
                }}
              />
            </div>
          </div>

          {/* Message Body Card (Header + Body + Footer) */}
          <div
            style={{
              backgroundColor: CARD_WHITE,
              borderRadius: '8px',
              padding: '8px 10px',
              border: '1px solid #DDD7CE',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            {showHeaderFooter && (
              <div style={{ borderBottom: '1px solid #F1F5F9', paddingBottom: '5px' }}>
                <input
                  type="text"
                  maxLength={60}
                  value={headerText}
                  onChange={(e) => onUpdateNodeData(node.id, { headerText: e.target.value })}
                  placeholder="Header title (optional)"
                  style={{
                    width: '100%',
                    border: 'none',
                    outline: 'none',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#1E293B',
                  }}
                />
                <div style={{ textAlign: 'right', fontSize: '9.5px', color: '#94A3B8' }}>
                  {headerText.length}/60
                </div>
              </div>
            )}

            <div>
              <textarea
                rows={3}
                maxLength={1024}
                value={messageText}
                onChange={(e) => onUpdateNodeData(node.id, { messageText: e.target.value })}
                placeholder="Write WhatsApp message body..."
                style={{
                  width: '100%',
                  border: 'none',
                  outline: 'none',
                  resize: 'vertical',
                  fontSize: '12.5px',
                  lineHeight: 1.4,
                  color: '#1E293B',
                  fontFamily: 'inherit',
                  background: 'transparent',
                }}
              />
              <div style={{ textAlign: 'right', fontSize: '9.5px', color: '#94A3B8' }}>
                {messageText.length}/1024
              </div>
            </div>

            {showHeaderFooter && (
              <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '5px' }}>
                <input
                  type="text"
                  maxLength={60}
                  value={footerText}
                  onChange={(e) => onUpdateNodeData(node.id, { footerText: e.target.value })}
                  placeholder="Footer text (e.g. Powered by NotifyIQ)"
                  style={{
                    width: '100%',
                    border: 'none',
                    outline: 'none',
                    fontSize: '11.5px',
                    color: '#64748B',
                  }}
                />
                <div style={{ textAlign: 'right', fontSize: '9.5px', color: '#94A3B8' }}>
                  {footerText.length}/60
                </div>
              </div>
            )}
          </div>

          {/* Interactive List Sections (Screenshot 1 Left Node Style) */}
          {hasList && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {listSections.map((sec, sIdx) => (
                <div key={sec.id || sIdx} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  {/* Section Title Box */}
                  <div
                    style={{
                      position: 'relative',
                      backgroundColor: CARD_WHITE,
                      borderRadius: '8px',
                      padding: '8px 10px',
                      border: '1px solid #DDD7CE',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNodeData(node.id, {
                          listSections: listSections.filter((_, i) => i !== sIdx),
                        })
                      }
                      title="Remove list section"
                      style={{
                        position: 'absolute',
                        top: '4px',
                        left: '5px',
                        background: 'none',
                        border: 'none',
                        color: '#64748B',
                        cursor: 'pointer',
                        fontSize: '12px',
                        padding: 0,
                      }}
                    >
                      ⊗
                    </button>
                    <input
                      type="text"
                      maxLength={24}
                      value={sec.title}
                      onChange={(e) => {
                        const next = listSections.map((s, i) =>
                          i === sIdx ? { ...s, title: e.target.value } : s,
                        );
                        onUpdateNodeData(node.id, { listSections: next });
                      }}
                      placeholder="Section Title"
                      style={{
                        width: '100%',
                        border: 'none',
                        outline: 'none',
                        paddingLeft: '14px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#1E293B',
                      }}
                    />
                    <div style={{ textAlign: 'right', fontSize: '9.5px', color: '#94A3B8' }}>
                      {(sec.title || '').length}/24
                    </div>
                  </div>

                  {/* List Rows with Individual Right Branch Ports */}
                  {(sec.rows || []).map((row, rIdx) => (
                    <div
                      key={row.id || rIdx}
                      style={{
                        position: 'relative',
                        backgroundColor: CARD_WHITE,
                        borderRadius: '8px',
                        padding: '8px 10px',
                        border: '1px solid #DDD7CE',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const next = listSections.map((s, i) =>
                            i === sIdx
                              ? { ...s, rows: s.rows.filter((_, ri) => ri !== rIdx) }
                              : s,
                          );
                          onUpdateNodeData(node.id, { listSections: next });
                        }}
                        title="Remove list row"
                        style={{
                          position: 'absolute',
                          top: '4px',
                          left: '5px',
                          background: 'none',
                          border: 'none',
                          color: '#64748B',
                          cursor: 'pointer',
                          fontSize: '12px',
                          padding: 0,
                        }}
                      >
                        ⊗
                      </button>
                      <div style={{ flex: 1, paddingLeft: '14px', minWidth: 0 }}>
                        <input
                          type="text"
                          maxLength={24}
                          value={row.title}
                          onChange={(e) => {
                            const next = listSections.map((s, i) =>
                              i === sIdx
                                ? {
                                    ...s,
                                    rows: s.rows.map((rw, ri) =>
                                      ri === rIdx ? { ...rw, title: e.target.value } : rw,
                                    ),
                                  }
                                : s,
                            );
                            onUpdateNodeData(node.id, { listSections: next });
                          }}
                          placeholder="Row title"
                          style={{
                            width: '100%',
                            border: 'none',
                            outline: 'none',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: '#1E293B',
                          }}
                        />
                        <div style={{ textAlign: 'right', fontSize: '9px', color: '#94A3B8' }}>
                          {(row.title || '').length}/24
                        </div>
                        <input
                          type="text"
                          maxLength={72}
                          value={row.description || ''}
                          onChange={(e) => {
                            const next = listSections.map((s, i) =>
                              i === sIdx
                                ? {
                                    ...s,
                                    rows: s.rows.map((rw, ri) =>
                                      ri === rIdx ? { ...rw, description: e.target.value } : rw,
                                    ),
                                  }
                                : s,
                            );
                            onUpdateNodeData(node.id, { listSections: next });
                          }}
                          placeholder="Row description (optional)"
                          style={{
                            width: '100%',
                            border: 'none',
                            outline: 'none',
                            fontSize: '11px',
                            color: '#64748B',
                            marginTop: '2px',
                          }}
                        />
                        <div style={{ textAlign: 'right', fontSize: '9px', color: '#94A3B8' }}>
                          {(row.description || '').length}/72
                        </div>
                      </div>
                      {renderPortDot(row.id, `Branch from "${row.title}"`, row.title)}
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => handleAddListRow(sIdx)}
                    style={{
                      width: '100%',
                      backgroundColor: CARD_WHITE,
                      border: '1px solid #DDD7CE',
                      borderRadius: '8px',
                      padding: '7px',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    + Add List Item
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Quick Reply Buttons (Screenshot 1 Top & Screenshot 2 Right Style) */}
          {!hasList && (
            <>
              {buttons.map((btn, idx) => (
                <div
                  key={btn.id || idx}
                  style={{
                    position: 'relative',
                    backgroundColor: CARD_WHITE,
                    borderRadius: '8px',
                    padding: '9px 10px',
                    border: '1px solid #DDD7CE',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNodeData(node.id, {
                        buttons: buttons.filter((_, bIdx) => bIdx !== idx),
                      })
                    }
                    title="Delete button"
                    style={{
                      position: 'absolute',
                      top: '5px',
                      left: '6px',
                      background: 'none',
                      border: 'none',
                      color: '#64748B',
                      cursor: 'pointer',
                      fontSize: '12px',
                      padding: 0,
                    }}
                  >
                    ⊗
                  </button>
                  <div style={{ flex: 1, paddingLeft: '14px' }}>
                    <input
                      type="text"
                      maxLength={20}
                      value={btn.title}
                      onChange={(e) => {
                        const next = buttons.map((b, bIdx) =>
                          bIdx === idx ? { ...b, title: e.target.value } : b,
                        );
                        onUpdateNodeData(node.id, { buttons: next });
                      }}
                      placeholder="Button label"
                      style={{
                        width: '100%',
                        border: 'none',
                        outline: 'none',
                        textAlign: 'center',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0284C7',
                        background: 'transparent',
                      }}
                    />
                    <div style={{ textAlign: 'right', fontSize: '9.5px', color: '#94A3B8' }}>
                      {(btn.title || '').length}/20
                    </div>
                  </div>
                  {renderPortDot(btn.id, `Branch from "${btn.title}"`, btn.title)}
                </div>
              ))}

              {buttons.length < 3 && (
                <button
                  type="button"
                  onClick={handleAddButton}
                  style={{
                    width: '100%',
                    backgroundColor: CARD_WHITE,
                    border: '1px solid #DDD7CE',
                    borderRadius: '8px',
                    padding: '9px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#1E293B',
                    cursor: 'pointer',
                  }}
                >
                  + Add Button
                </button>
              )}
            </>
          )}

          {/* Set Delay & Set Timeout */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '2px' }}>
            <div style={{ fontSize: '11.5px', color: '#475569', fontWeight: 600 }}>Set Delay</div>
            <input
              type="number"
              min={0}
              max={60}
              value={delaySeconds}
              onChange={(e) =>
                onUpdateNodeData(node.id, {
                  delaySeconds: e.target.value === '' ? '' : Number(e.target.value),
                })
              }
              placeholder="Type delay in seconds..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                backgroundColor: CARD_WHITE,
                border: '1px solid #DDD7CE',
                borderRadius: '8px',
                padding: '7px 10px',
                fontSize: '12px',
                color: '#334155',
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '2px' }}>
              <span style={{ fontSize: '11.5px', color: '#475569', fontWeight: 600 }}>Set Timeout</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {timeoutEnabled && (
                  <>
                    <input
                      type="number"
                      min={10}
                      max={86400}
                      value={timeoutSeconds}
                      onChange={(e) =>
                        onUpdateNodeData(node.id, { timeoutSeconds: Number(e.target.value) || 300 })
                      }
                      style={{
                        width: '58px',
                        padding: '2px 5px',
                        borderRadius: '5px',
                        border: '1px solid #CBD5E1',
                        fontSize: '11px',
                      }}
                    />
                    <span style={{ fontSize: '10.5px', color: '#64748B' }}>s</span>
                    {renderPortDot('timeout', 'Timeout fallback branch', 'timeout')}
                  </>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={timeoutEnabled}
                  onClick={() => onUpdateNodeData(node.id, { timeoutEnabled: !timeoutEnabled })}
                  style={{
                    width: '36px',
                    height: '19px',
                    borderRadius: '999px',
                    border: 'none',
                    backgroundColor: timeoutEnabled ? TEAL_ACCENT : '#CBD5E1',
                    position: 'relative',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '2px',
                      left: timeoutEnabled ? '19px' : '2px',
                      width: '15px',
                      height: '15px',
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                      transition: 'left 0.15s ease',
                    }}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom + Add Content Bar */}
        <div style={{ position: 'relative', marginTop: '6px' }} onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setShowAddContentMenu((v) => !v)}
            style={{
              width: '100%',
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '8px',
              padding: '7px',
              fontSize: '12px',
              fontWeight: 700,
              color: '#334155',
              cursor: 'pointer',
            }}
          >
            + Add Content
          </button>

          {showAddContentMenu && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: '38px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #CBD5E1',
                borderRadius: '10px',
                boxShadow: '0 12px 30px rgba(15, 23, 42, 0.16)',
                padding: '6px',
                zIndex: 50,
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  onUpdateNodeData(node.id, { showHeaderFooter: !showHeaderFooter });
                  setShowAddContentMenu(false);
                }}
                style={menuBtnStyle}
              >
                {showHeaderFooter ? '✓ Hide Header & Footer' : '+ Header & Footer Text'}
              </button>
              {!hasList ? (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateNodeData(node.id, {
                      headerText: headerText || 'Our Services',
                      listButtonText: data.listButtonText || 'View Options',
                      listSections: [
                        {
                          id: makeHandleId('sec'),
                          title: 'Service Options',
                          rows: [
                            { id: makeHandleId('list'), title: 'Option 1', description: 'Details for option 1' },
                            { id: makeHandleId('list'), title: 'Option 2', description: 'Details for option 2' },
                          ],
                        },
                      ],
                      buttons: [],
                    });
                    setShowAddContentMenu(false);
                  }}
                  style={menuBtnStyle}
                >
                  ☰ Switch to Interactive List Menu
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateNodeData(node.id, {
                      listSections: [],
                      buttons: [{ id: makeHandleId('btn'), title: 'Continue' }],
                    });
                    setShowAddContentMenu(false);
                  }}
                  style={menuBtnStyle}
                >
                  ▢ Switch to Quick Reply Buttons
                </button>
              )}
              {onSpawnChildNode && (
                <>
                  <div style={{ height: '1px', background: '#E2E8F0', margin: '3px 0' }} />
                  <button
                    type="button"
                    onClick={() => {
                      const handle = buttons[0]?.id || listSections[0]?.rows?.[0]?.id || 'default';
                      onSpawnChildNode(node.id, handle, 'send_message', 'Follow-up Message');
                      setShowAddContentMenu(false);
                    }}
                    style={menuBtnStyle}
                  >
                    ↳ Add Connected Message Node
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const handle = buttons[0]?.id || listSections[0]?.rows?.[0]?.id || 'default';
                      onSpawnChildNode(node.id, handle, 'api_call', 'API Call');
                      setShowAddContentMenu(false);
                    }}
                    style={menuBtnStyle}
                  >
                    ↳ Add Connected API Call
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ── 3. INTEGRATION & LOGIC NODES (Condition / API Call / WA Flow / AI / Webhook / Action / Handoff) ── */
  const accent = getNodeColor(node.type);
  const isCondition = node.type === 'condition';
  const isApi = node.type === 'api_call' || node.type === 'http_request';

  return (
    <div
      data-node-id={node.id}
      onMouseDown={(e) => {
        if (!isLocked) onStartDragNode(e, node.id);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelectNode(node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onInspectNode(node.id);
      }}
      style={{
        position: 'absolute',
        left: `${node.position.x}px`,
        top: `${node.position.y}px`,
        width: '252px',
        borderRadius: '14px',
        backgroundColor: CARD_WHITE,
        border: isHighlighted
          ? '2px solid #10B981'
          : isSelected
          ? `2px solid ${accent}`
          : canDropTarget
          ? '2px dashed #10B981'
          : '1px solid #E2E8F0',
        boxShadow: isSelected
          ? '0 10px 26px rgba(15, 23, 42, 0.16)'
          : '0 6px 18px rgba(15, 23, 42, 0.08)',
        padding: '8px',
        zIndex: isSelected || isHighlighted ? 20 : 10,
        userSelect: 'none',
      }}
    >
      {renderTargetPort()}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: '#F8FAFC',
          borderRadius: '10px',
          padding: '8px 10px',
          marginBottom: '6px',
          borderLeft: `5px solid ${accent}`,
          cursor: isLocked ? 'default' : 'grab',
        }}
      >
        <span style={{ fontSize: '11.5px', fontWeight: 800, color: accent, textTransform: 'uppercase', letterSpacing: '0.4px' }}>
          {node.type.replace(/_/g, ' ')}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onInspectNode(node.id);
            }}
            title="Configure node"
            style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '2px' }}
          >
            <Icon name="sliders" size={13} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNode(node.id);
            }}
            title="Delete node"
            style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '2px' }}
          >
            <Icon name="trash" size={13} />
          </button>
          {!isCondition && !isApi && renderPortDot('default', 'Drag to connect next node')}
        </div>
      </div>

      <div
        style={{
          backgroundColor: STONE_BODY_BG,
          borderRadius: '9px',
          padding: '9px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          minWidth: 0,
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', wordBreak: 'normal', overflowWrap: 'anywhere' }}>
          {data.label || node.type}
        </div>
        <div
          style={{
            backgroundColor: CARD_WHITE,
            borderRadius: '7px',
            padding: '7px 9px',
            border: '1px solid #DDD7CE',
            fontSize: '11.5px',
            color: '#475569',
            wordBreak: 'normal',
            overflowWrap: 'anywhere',
            maxWidth: '100%',
            minWidth: 0,
            boxSizing: 'border-box',
          }}
        >
          {node.type === 'condition' &&
            `${data.conditionType || 'sentiment'}: ${data.variablePath ? `${data.variablePath} ` : ''}${data.operator || 'equals'} "${data.value || 'positive'}"`}
          {isApi && `${data.method || 'GET'} ${data.url || 'Configure endpoint...'}`}
          {node.type === 'webhook_dispatch' &&
            `Event: ${data.webhookEvent || 'flow.executed'} (${(data.targetWebhookIds?.length || 0) + (data.externalWebhookUrls?.length || 0)} apps)`}
          {node.type === 'send_whatsapp_flow' &&
            `${data.bodyText || data.flowBodyText || 'Send Meta WhatsApp Flow Form'}${data.flowName ? ` (${data.flowName})` : ''}`}
          {node.type === 'ai_respond' &&
            (data.useKnowledgeBase !== false ? 'RAG Knowledge Base + AI Reply' : data.systemPrompt || 'AI Prompt Reply')}
          {node.type === 'action' &&
            (data.actionType === 'set_variable'
              ? `Set ${data.variableName || 'var'} = ${data.variableValue || ''}`
              : data.actionType === 'update_lead_status'
              ? `Lead Status -> ${data.leadStatus || 'qualified'}`
              : `Tag: ${data.tagName || 'lead'}`)}
          {node.type === 'human_handoff' && (data.reason || 'Escalate to live inbox agent')}
        </div>

        {/* Named Output Handles for Condition & API Nodes */}
        {isCondition && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={branchRowStyle}>
              <span style={{ color: '#059669', fontWeight: 700 }}>True / Match</span>
              {renderPortDot('true', 'Branch when True', 'true')}
            </div>
            <div style={branchRowStyle}>
              <span style={{ color: '#DC2626', fontWeight: 700 }}>False / Else</span>
              {renderPortDot('false', 'Branch when False', 'false')}
            </div>
          </div>
        )}

        {isApi && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={branchRowStyle}>
              <span style={{ color: '#0284C7', fontWeight: 700 }}>Success / Next</span>
              {renderPortDot('success', 'Branch after API call')}
            </div>
            <div style={branchRowStyle}>
              <span style={{ color: '#DC2626', fontWeight: 700 }}>Error Fallback</span>
              {renderPortDot('error', 'Branch on API error', 'error')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const menuBtnStyle: React.CSSProperties = {
  width: '100%',
  textAlign: 'left',
  padding: '6px 9px',
  borderRadius: '6px',
  border: 'none',
  background: 'transparent',
  fontSize: '11.5px',
  fontWeight: 600,
  color: '#1E293B',
  cursor: 'pointer',
};

const branchRowStyle: React.CSSProperties = {
  backgroundColor: '#FFFFFF',
  borderRadius: '6px',
  padding: '5px 8px',
  border: '1px solid #DDD7CE',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  fontSize: '11px',
};
